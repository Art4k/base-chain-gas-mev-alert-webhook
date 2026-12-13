import { KNOWN_BASE_DEX_ROUTERS } from "./config.js";
import { hexToBigInt, weiToGwei } from "./baseRpc.js";
import type {
  AlertSeverity,
  ChainSnapshot,
  DexCluster,
  MevOutlierTx,
  RpcBlock,
  RpcFeeHistory,
  RpcTransaction
} from "./types.js";

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * (sorted.length - 1))));
  return sorted[idx];
}

function computeEffectivePriorityFeeWei(tx: RpcTransaction, baseFeeWei: bigint): bigint {
  if (tx.maxPriorityFeePerGas) {
    const tip = hexToBigInt(tx.maxPriorityFeePerGas);
    if (tx.maxFeePerGas) {
      const maxFee = hexToBigInt(tx.maxFeePerGas);
      const cap = maxFee > baseFeeWei ? maxFee - baseFeeWei : 0n;
      return tip < cap ? tip : cap;
    }
    return tip;
  }

  if (tx.gasPrice) {
    const gasPrice = hexToBigInt(tx.gasPrice);
    return gasPrice > baseFeeWei ? gasPrice - baseFeeWei : 0n;
  }

  return 0n;
}

function computeSeverity(score: number, baseFeeSpikeRatio: number): AlertSeverity {
  if (score >= 80 || baseFeeSpikeRatio >= 4) return "critical";
  if (score >= 60 || baseFeeSpikeRatio >= 2.5) return "high";
  if (score >= 35 || baseFeeSpikeRatio >= 1.6) return "elevated";
  return "normal";
}

export function analyzeBaseBlock(
  block: RpcBlock,
  feeHistory: RpcFeeHistory | null,
  rpcEndpoint: string,
  now = new Date()
): ChainSnapshot {
  const blockNumber = Number(hexToBigInt(block.number));
  const blockTimestampSec = Number(hexToBigInt(block.timestamp));
  const gasLimit = Number(hexToBigInt(block.gasLimit));
  const gasUsed = Number(hexToBigInt(block.gasUsed));
  const gasUtilizationPct = gasLimit > 0 ? round2((gasUsed / gasLimit) * 100) : 0;

  const baseFeeWei = hexToBigInt(block.baseFeePerGas);
  const baseFeeGwei = round4(weiToGwei(baseFeeWei));

  // Compute baseline base fee from eth_feeHistory (excluding trailing next-block forecast)
  let baselineBaseFeeGwei = baseFeeGwei;
  if (feeHistory && feeHistory.baseFeePerGas.length > 1) {
    const historical = feeHistory.baseFeePerGas
      .slice(0, -1)
      .map((h) => weiToGwei(hexToBigInt(h)))
      .filter((v) => v > 0)
      .sort((a, b) => a - b);
    if (historical.length > 0) {
      baselineBaseFeeGwei = round4(percentile(historical, 50));
    }
  }

  const baseFeeSpikeRatio =
    baselineBaseFeeGwei > 0 ? round2(baseFeeGwei / baselineBaseFeeGwei) : 1;

  // Exclude system deposit txs (type 0x7e on OP Stack / Base) when analyzing user/MEV priority fees
  const userTxs = (block.transactions || []).filter((tx) => tx.type !== "0x7e");
  const txTipEntries = userTxs.map((tx, fallbackIdx) => {
    const idx = tx.transactionIndex ? Number(hexToBigInt(tx.transactionIndex)) : fallbackIdx;
    const priorityWei = computeEffectivePriorityFeeWei(tx, baseFeeWei);
    const priorityFeeGwei = round4(weiToGwei(priorityWei));
    const toLower = tx.to ? tx.to.toLowerCase() : null;
    const protocolLabel = toLower ? (KNOWN_BASE_DEX_ROUTERS[toLower] ?? null) : null;
    return {
      tx,
      index: idx,
      toLower,
      protocolLabel,
      priorityFeeGwei
    };
  });

  const sortedTips = txTipEntries.map((e) => e.priorityFeeGwei).sort((a, b) => a - b);
  const medianPriorityFeeGwei = round4(percentile(sortedTips, 50));
  const p90PriorityFeeGwei = round4(percentile(sortedTips, 90));
  const maxPriorityFeeGwei = round4(sortedTips.length ? sortedTips[sortedTips.length - 1] : 0);

  // Top-of-block Priority Gas Auction (PGA) analysis:
  // On Base L2, searchers compete for top-of-block ordering via high priority fees.
  const orderedByIndex = [...txTipEntries].sort((a, b) => a.index - b.index);
  const topSlice = orderedByIndex.slice(0, Math.min(5, orderedByIndex.length));
  const topSliceMaxTip = topSlice.reduce((m, e) => Math.max(m, e.priorityFeeGwei), 0);
  const effectiveMedianFloor = Math.max(medianPriorityFeeGwei, 0.001);
  const topOfBlockRatio = round2(topSliceMaxTip / effectiveMedianFloor);

  // Detect priority fee outliers (tips >= 5x median and >= 0.05 Gwei)
  const outlierThreshold = Math.max(effectiveMedianFloor * 5, 0.05);
  const outliers: MevOutlierTx[] = txTipEntries
    .filter((e) => e.priorityFeeGwei >= outlierThreshold)
    .sort((a, b) => b.priorityFeeGwei - a.priorityFeeGwei)
    .slice(0, 6)
    .map((e) => ({
      hash: e.tx.hash,
      index: e.index,
      from: e.tx.from,
      to: e.tx.to,
      protocolLabel: e.protocolLabel,
      priorityFeeGwei: e.priorityFeeGwei,
      ratioToMedian: round2(e.priorityFeeGwei / effectiveMedianFloor)
    }));

  // Detect clustered activity hitting the same contract/DEX router with elevated tips (arbitrage/backrun/sandwich pattern)
  const targetBuckets = new Map<
    string,
    {
      protocolLabel: string | null;
      txCount: number;
      maxPriorityFeeGwei: number;
      topOfBlockCount: number;
    }
  >();

  for (const entry of txTipEntries) {
    if (!entry.toLower) continue;
    const isDexOrElevated = entry.protocolLabel !== null || entry.priorityFeeGwei >= outlierThreshold;
    if (!isDexOrElevated) continue;

    const existing = targetBuckets.get(entry.toLower) ?? {
      protocolLabel: entry.protocolLabel,
      txCount: 0,
      maxPriorityFeeGwei: 0,
      topOfBlockCount: 0
    };
    existing.txCount += 1;
    existing.maxPriorityFeeGwei = Math.max(existing.maxPriorityFeeGwei, entry.priorityFeeGwei);
    if (entry.index <= 10) existing.topOfBlockCount += 1;
    targetBuckets.set(entry.toLower, existing);
  }

  const clusters: DexCluster[] = [...targetBuckets.entries()]
    .filter(([, bucket]) => bucket.txCount >= 3 && (bucket.topOfBlockCount >= 1 || bucket.maxPriorityFeeGwei >= outlierThreshold))
    .map(([target, bucket]) => ({
      target,
      protocolLabel: bucket.protocolLabel,
      txCount: bucket.txCount,
      maxPriorityFeeGwei: round4(bucket.maxPriorityFeeGwei),
      topOfBlockCount: bucket.topOfBlockCount
    }))
    .sort((a, b) => b.maxPriorityFeeGwei - a.maxPriorityFeeGwei || b.txCount - a.txCount)
    .slice(0, 5);

  // Composite MEV & Gas Anomaly Score (0-100)
  let score = 0;
  const signals: string[] = [];

  if (topOfBlockRatio >= 25 && topSliceMaxTip >= 0.1) {
    score += 35;
    signals.push(`Extreme top-of-block PGA bid (${topSliceMaxTip} Gwei, ${topOfBlockRatio}x block median)`);
  } else if (topOfBlockRatio >= 10 && topSliceMaxTip >= 0.05) {
    score += 22;
    signals.push(`Elevated top-of-block priority auction (${topSliceMaxTip} Gwei, ${topOfBlockRatio}x median)`);
  } else if (topOfBlockRatio >= 5 && topSliceMaxTip >= 0.02) {
    score += 10;
    signals.push(`Moderate top-of-block tip competition (${topSliceMaxTip} Gwei)`);
  }

  if (outliers.length >= 5) {
    score += 25;
    signals.push(`${outliers.length}+ high-tip priority outlier transactions in block`);
  } else if (outliers.length >= 2) {
    score += 15;
    signals.push(`${outliers.length} high-tip priority outlier transactions detected`);
  } else if (outliers.length === 1) {
    score += 7;
  }

  if (clusters.length >= 2) {
    score += 25;
    signals.push(`Multi-router DEX clustering (${clusters.map((c) => c.protocolLabel || c.target.slice(0, 10)).join(", ")})`);
  } else if (clusters.length === 1) {
    score += 15;
    const c = clusters[0];
    signals.push(`Clustered swaps on ${c.protocolLabel || c.target.slice(0, 10)} (${c.txCount} txs, max tip ${c.maxPriorityFeeGwei} Gwei)`);
  }

  if (gasUtilizationPct >= 90) {
    score += 15;
    signals.push(`Block gas congestion critical (${gasUtilizationPct}% full)`);
  } else if (gasUtilizationPct >= 75) {
    score += 8;
    signals.push(`Block gas utilization elevated (${gasUtilizationPct}% full)`);
  }

  if (baseFeeSpikeRatio >= 3 && baseFeeGwei >= 0.05) {
    score += 15;
    signals.push(`Base fee surged ${baseFeeSpikeRatio}x above rolling baseline (${baseFeeGwei} Gwei)`);
  } else if (baseFeeSpikeRatio >= 1.8 && baseFeeGwei >= 0.02) {
    score += 8;
    signals.push(`Base fee rising ${baseFeeSpikeRatio}x above rolling baseline`);
  }

  score = Math.min(100, Math.round(score));
  const severity = computeSeverity(score, baseFeeSpikeRatio);

  const alertReasons: string[] = [];
  if (baseFeeGwei >= 0.5 || (baseFeeSpikeRatio >= 2.5 && baseFeeGwei >= 0.05)) {
    alertReasons.push(`Gas spike: base fee ${baseFeeGwei} Gwei (${baseFeeSpikeRatio}x baseline)`);
  }
  if (maxPriorityFeeGwei >= 0.5) {
    alertReasons.push(`Priority fee spike: max tip ${maxPriorityFeeGwei} Gwei`);
  }
  if (score >= 60) {
    alertReasons.push(`MEV anomaly score ${score}/100 (${severity})`);
  }

  // Approximate swap cost in Gwei for 180,000 gas
  const estimatedSwapCostGwei = round2((baseFeeGwei + medianPriorityFeeGwei) * 180_000);

  return {
    chain: "base",
    chainId: 8453,
    blockNumber,
    blockHash: block.hash,
    blockTimestamp: new Date(blockTimestampSec * 1000).toISOString(),
    analyzedAt: now.toISOString(),
    txCount: (block.transactions || []).length,
    rpcEndpoint,
    gas: {
      baseFeeGwei,
      baselineBaseFeeGwei,
      baseFeeSpikeRatio,
      medianPriorityFeeGwei,
      p90PriorityFeeGwei,
      maxPriorityFeeGwei,
      gasUsed,
      gasLimit,
      gasUtilizationPct,
      estimatedSwapCostGwei
    },
    mev: {
      score,
      severity,
      signals: signals.length > 0 ? signals : ["Normal Base L2 block-space and priority fee distribution"],
      topOfBlockRatio,
      highTipTxCount: outliers.length,
      dexClusterCount: clusters.length,
      outliers,
      clusters
    },
    alertRecommended: alertReasons.length > 0,
    alertReasons
  };
}

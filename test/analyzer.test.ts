import { describe, expect, it } from "vitest";
import { analyzeBaseBlock } from "../src/analyzer.js";
import type { RpcBlock, RpcFeeHistory, RpcTransaction } from "../src/types.js";

function gweiHex(gwei: number): string {
  return "0x" + BigInt(Math.round(gwei * 1e9)).toString(16);
}

function makeTx(
  index: number,
  priorityGwei: number,
  to: string,
  baseFeeGwei = 0.01,
  type = "0x2"
): RpcTransaction {
  return {
    hash: `0x${index.toString(16).padStart(64, "0")}`,
    from: `0x${(index + 1).toString(16).padStart(40, "a")}`,
    to,
    value: "0x0",
    gas: "0x30d40",
    maxPriorityFeePerGas: gweiHex(priorityGwei),
    maxFeePerGas: gweiHex(baseFeeGwei + priorityGwei + 0.05),
    transactionIndex: `0x${index.toString(16)}`,
    type
  };
}

describe("analyzeBaseBlock", () => {
  it("reports normal severity on a calm Base L2 block", () => {
    const txs: RpcTransaction[] = [
      // OP Stack system deposit tx should be ignored for user tip stats
      makeTx(0, 0, "0x4200000000000000000000000000000000000015", 0.01, "0x7e"),
      ...Array.from({ length: 12 }, (_, i) =>
        makeTx(i + 1, 0.005, `0x${(i + 10).toString(16).padStart(40, "1")}`, 0.01)
      )
    ];

    const block: RpcBlock = {
      number: "0x17d7840", // 25,000,000
      hash: "0x" + "ab".repeat(32),
      parentHash: "0x" + "cd".repeat(32),
      timestamp: "0x675b8000",
      gasLimit: "0x" + (60_000_000).toString(16),
      gasUsed: "0x" + (18_000_000).toString(16), // 30%
      baseFeePerGas: gweiHex(0.01),
      transactions: txs
    };

    const feeHistory: RpcFeeHistory = {
      oldestBlock: "0x17d7836",
      baseFeePerGas: Array(11).fill(gweiHex(0.01)),
      gasUsedRatio: Array(10).fill(0.3)
    };

    const snap = analyzeBaseBlock(block, feeHistory, "https://mainnet.base.org", new Date("2026-12-13T20:00:00Z"));
    expect(snap.chain).toBe("base");
    expect(snap.blockNumber).toBe(25_000_000);
    expect(snap.gas.baseFeeGwei).toBe(0.01);
    expect(snap.gas.baseFeeSpikeRatio).toBe(1);
    expect(snap.gas.gasUtilizationPct).toBe(30);
    expect(snap.mev.score).toBeLessThan(20);
    expect(snap.mev.severity).toBe("normal");
    expect(snap.alertRecommended).toBe(false);
  });

  it("detects high/critical gas spike and top-of-block PGA + DEX clustering MEV anomaly", () => {
    const uniswapRouter = "0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad";
    const aerodromeRouter = "0xcf77a3ba9a5ca399b7c97c74d54e5b1beb874e43";

    const txs: RpcTransaction[] = [
      makeTx(0, 0, "0x4200000000000000000000000000000000000015", 0.8, "0x7e"),
      // Top-of-block MEV PGA searchers bidding huge tips into Uniswap & Aerodrome
      makeTx(1, 3.5, uniswapRouter, 0.8),
      makeTx(2, 2.8, uniswapRouter, 0.8),
      makeTx(3, 2.2, uniswapRouter, 0.8),
      makeTx(4, 1.9, aerodromeRouter, 0.8),
      makeTx(5, 1.6, aerodromeRouter, 0.8),
      makeTx(6, 1.4, aerodromeRouter, 0.8),
      // Normal background transactions
      ...Array.from({ length: 18 }, (_, i) =>
        makeTx(i + 7, 0.02, `0x${(i + 100).toString(16).padStart(40, "2")}`, 0.8)
      )
    ];

    const block: RpcBlock = {
      number: "0x17d7841",
      hash: "0x" + "ef".repeat(32),
      parentHash: "0x" + "ab".repeat(32),
      timestamp: "0x675b8002",
      gasLimit: "0x" + (60_000_000).toString(16),
      gasUsed: "0x" + (56_400_000).toString(16), // 94% full
      baseFeePerGas: gweiHex(0.8), // 8x spike vs 0.1 baseline
      transactions: txs
    };

    const feeHistory: RpcFeeHistory = {
      oldestBlock: "0x17d7837",
      baseFeePerGas: [...Array(10).fill(gweiHex(0.1)), gweiHex(0.8)],
      gasUsedRatio: Array(10).fill(0.45)
    };

    const snap = analyzeBaseBlock(block, feeHistory, "https://mainnet.base.org", new Date("2026-12-13T20:00:02Z"));
    expect(snap.gas.baseFeeGwei).toBe(0.8);
    expect(snap.gas.baseFeeSpikeRatio).toBe(8);
    expect(snap.gas.gasUtilizationPct).toBe(94);
    expect(snap.mev.score).toBeGreaterThanOrEqual(80);
    expect(snap.mev.severity).toBe("critical");
    expect(snap.mev.outliers.length).toBeGreaterThanOrEqual(5);
    expect(snap.mev.clusters.length).toBe(2);
    expect(snap.mev.clusters[0].protocolLabel).toBe("Uniswap Universal Router");
    expect(snap.alertRecommended).toBe(true);
    expect(snap.alertReasons.length).toBeGreaterThanOrEqual(2);
  });
});

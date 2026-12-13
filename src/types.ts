export type SupportedChain = "base" | "polygon" | "ethereum";

export type PlanTier = "pro_30d" | "team_90d" | "lifetime";

export type WebhookChannel = "discord" | "telegram" | "custom";

export type AlertSeverity = "normal" | "elevated" | "high" | "critical";

export interface Env {
  ALERTS_KV?: KVNamespace;
  TOKEN_SIGNING_SECRET?: string;
  OWNER_PAYOUT_ADDRESS?: string;
  SERVICE_NAME?: string;
  OPERATOR_JURISDICTION?: string;
  BASE_RPC_URLS?: string;
  POLYGON_RPC_URLS?: string;
  ETHEREUM_RPC_URLS?: string;
  CRON_ADMIN_KEY?: string;
}

export interface ChainConfig {
  id: SupportedChain;
  name: string;
  chainId: number;
  usdcAddress: string;
  usdcDecimals: number;
  explorerBaseUrl: string;
  minConfirmations: number;
  defaultRpcUrls: string[];
}

export interface PricingTierConfig {
  id: PlanTier;
  name: string;
  priceUsdc: number;
  minAmountBaseUnits: bigint;
  durationDays: number;
  maxWebhooks: number;
  description: string;
  features: string[];
}

export interface RpcTransaction {
  hash: string;
  from: string;
  to: string | null;
  value: string;
  gas: string;
  gasPrice?: string;
  maxFeePerGas?: string;
  maxPriorityFeePerGas?: string;
  nonce?: string;
  transactionIndex?: string;
  input?: string;
  type?: string;
}

export interface RpcBlock {
  number: string;
  hash: string;
  parentHash: string;
  timestamp: string;
  gasLimit: string;
  gasUsed: string;
  baseFeePerGas?: string;
  transactions: RpcTransaction[];
}

export interface RpcFeeHistory {
  oldestBlock: string;
  baseFeePerGas: string[];
  gasUsedRatio: number[];
  reward?: string[][];
}

export interface RpcLog {
  address: string;
  topics: string[];
  data: string;
  blockNumber: string;
  transactionHash: string;
  logIndex: string;
  removed?: boolean;
}

export interface RpcTransactionReceipt {
  transactionHash: string;
  blockNumber: string;
  blockHash: string;
  from: string;
  to: string | null;
  status: string;
  logs: RpcLog[];
}

export interface MevOutlierTx {
  hash: string;
  index: number;
  from: string;
  to: string | null;
  protocolLabel: string | null;
  priorityFeeGwei: number;
  ratioToMedian: number;
}

export interface DexCluster {
  target: string;
  protocolLabel: string | null;
  txCount: number;
  maxPriorityFeeGwei: number;
  topOfBlockCount: number;
}

export interface GasMetrics {
  baseFeeGwei: number;
  baselineBaseFeeGwei: number;
  baseFeeSpikeRatio: number;
  medianPriorityFeeGwei: number;
  p90PriorityFeeGwei: number;
  maxPriorityFeeGwei: number;
  gasUsed: number;
  gasLimit: number;
  gasUtilizationPct: number;
  estimatedSwapCostGwei: number;
}

export interface MevAnalysis {
  score: number;
  severity: AlertSeverity;
  signals: string[];
  topOfBlockRatio: number;
  highTipTxCount: number;
  dexClusterCount: number;
  outliers: MevOutlierTx[];
  clusters: DexCluster[];
}

export interface ChainSnapshot {
  chain: "base";
  chainId: 8453;
  blockNumber: number;
  blockHash: string;
  blockTimestamp: string;
  analyzedAt: string;
  txCount: number;
  rpcEndpoint: string;
  gas: GasMetrics;
  mev: MevAnalysis;
  alertRecommended: boolean;
  alertReasons: string[];
}

export interface AccessTokenPayload {
  sub: string;
  txHash: string;
  chain: SupportedChain;
  tier: PlanTier;
  amountUsdc: number;
  maxWebhooks: number;
  iat: number;
  exp: number;
}

export interface PaymentRecord {
  txHash: string;
  chain: SupportedChain;
  payerAddress: string;
  recipientAddress: string;
  tokenContract: string;
  amountBaseUnits: string;
  amountUsdc: number;
  tier: PlanTier;
  blockNumber: number;
  confirmations: number;
  verifiedAt: string;
  expiresAt: string;
  receiptId: string;
}

export interface WebhookSubscription {
  id: string;
  ownerAddress: string;
  txHash: string;
  tier: PlanTier;
  label: string;
  channel: WebhookChannel;
  url: string;
  telegramChatId?: string;
  signingSecret?: string;
  gasSpikeThresholdGwei: number;
  priorityFeeThresholdGwei: number;
  mevScoreThreshold: number;
  minCooldownSeconds: number;
  enabled: boolean;
  createdAt: string;
  lastTriggeredAt?: string;
  triggerCount: number;
}

export interface AlertDeliveryResult {
  subscriptionId: string;
  channel: WebhookChannel;
  delivered: boolean;
  statusCode?: number;
  reason?: string;
  triggeredReasons: string[];
}

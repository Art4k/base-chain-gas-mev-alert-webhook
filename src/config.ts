import type { ChainConfig, Env, PlanTier, PricingTierConfig, SupportedChain } from "./types.js";

export const DEFAULT_SERVICE_NAME = "BasePulse — Base Chain Gas & MEV Alert Webhook";
export const DEFAULT_OWNER_PAYOUT_ADDRESS = "0xd7e0DB9790F1018B53c497CDF82b09B35C74D767";
export const DEFAULT_OPERATOR_JURISDICTION = "Lithuania (European Union)";

// Keccak256("Transfer(address,address,uint256)")
export const ERC20_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export const SUPPORTED_CHAINS: Record<SupportedChain, ChainConfig> = {
  base: {
    id: "base",
    name: "Base Mainnet",
    chainId: 8453,
    usdcAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    usdcDecimals: 6,
    explorerBaseUrl: "https://basescan.org",
    minConfirmations: 1,
    defaultRpcUrls: [
      "https://mainnet.base.org",
      "https://base-rpc.publicnode.com",
      "https://base.llamarpc.com"
    ]
  },
  polygon: {
    id: "polygon",
    name: "Polygon PoS",
    chainId: 137,
    usdcAddress: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
    usdcDecimals: 6,
    explorerBaseUrl: "https://polygonscan.com",
    minConfirmations: 2,
    defaultRpcUrls: [
      "https://polygon-bor-rpc.publicnode.com",
      "https://polygon-rpc.com"
    ]
  },
  ethereum: {
    id: "ethereum",
    name: "Ethereum Mainnet",
    chainId: 1,
    usdcAddress: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    usdcDecimals: 6,
    explorerBaseUrl: "https://etherscan.io",
    minConfirmations: 1,
    defaultRpcUrls: [
      "https://ethereum-rpc.publicnode.com",
      "https://eth.llamarpc.com"
    ]
  }
};

export const PRICING_TIERS: Record<PlanTier, PricingTierConfig> = {
  pro_30d: {
    id: "pro_30d",
    name: "Pro 30-Day Pass",
    priceUsdc: 9,
    minAmountBaseUnits: 9_000_000n,
    durationDays: 30,
    maxWebhooks: 5,
    description: "Real-time Base L2 gas spike & MEV anomaly webhooks for active traders and small communities.",
    features: [
      "Up to 5 Discord, Telegram, or Custom HMAC webhooks",
      "2-minute autonomous Cloudflare Cron monitoring",
      "Custom Gwei base-fee, priority-fee & MEV score thresholds",
      "Instant on-chain USDC activation (zero intermediaries)"
    ]
  },
  team_90d: {
    id: "team_90d",
    name: "Alpha Community 90-Day Pass",
    priceUsdc: 24,
    minAmountBaseUnits: 24_000_000n,
    durationDays: 90,
    maxWebhooks: 25,
    description: "Multi-channel alerting for DeFi protocols, alpha groups, and MEV monitoring teams.",
    features: [
      "Up to 25 Discord, Telegram, or Custom HMAC webhooks",
      "Multi-server routing with independent cooldowns",
      "Full programmatic REST API access token",
      "EU/LT verifiable JSON payment receipt"
    ]
  },
  lifetime: {
    id: "lifetime",
    name: "One-Time Access Token Mint",
    priceUsdc: 79,
    minAmountBaseUnits: 79_000_000n,
    durationDays: 3650,
    maxWebhooks: 50,
    description: "One-time non-custodial USDC mint for long-term access without recurring renewals.",
    features: [
      "Up to 50 Discord, Telegram, or Custom HMAC webhooks",
      "10-year cryptographic API access token",
      "Priority snapshot & on-demand trigger access",
      "No subscription renewals required"
    ]
  }
};

export const ORDERED_PRICING_TIERS: PricingTierConfig[] = [
  PRICING_TIERS.pro_30d,
  PRICING_TIERS.team_90d,
  PRICING_TIERS.lifetime
];

export const KNOWN_BASE_DEX_ROUTERS: Record<string, string> = {
  "0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad": "Uniswap Universal Router",
  "0x6ff5693b99212da76ad316178a184ab56d299b43": "Uniswap Universal Router v2",
  "0x2626664c2603336e57b271c5c0b26f421741e481": "Uniswap V3 SwapRouter02",
  "0xcf77a3ba9a5ca399b7c97c74d54e5b1beb874e43": "Aerodrome Router",
  "0xbe6d8f0d05cc4be24d5167a3ef062215be6d18a5": "Aerodrome Slipstream Router",
  "0xdef1c0ded9bec7f1a1670819833240f027b25eff": "0x Exchange Proxy",
  "0x1111111254eeb25477b68fb85ed929f73a960582": "1inch Router v5",
  "0x111111125421ca6dc452d289314280a0f8842a65": "1inch Router v6",
  "0x6131b5fae19ea4f9d964eac0408e4408b66337b5": "KyberSwap Router",
  "0x19ceead7105607cd444f5ad10dd51356436095a1": "Odos Router v2",
  "0x327df1e6de05895d2ab08513aadd9313fe505d86": "BaseSwap Router",
  "0x8c1a3cf8f83074169fe5d7ad50b978e1cd6b37c7": "AlienBase Router",
  "0xfb7e0f1bb7d56a7536e4b65f7088820588332a17": "SushiSwap RouteProcessor"
};

export function getOwnerPayoutAddress(env: Env): string {
  return (env.OWNER_PAYOUT_ADDRESS || DEFAULT_OWNER_PAYOUT_ADDRESS).trim();
}

export function getServiceName(env: Env): string {
  return (env.SERVICE_NAME || DEFAULT_SERVICE_NAME).trim();
}

export function getOperatorJurisdiction(env: Env): string {
  return (env.OPERATOR_JURISDICTION || DEFAULT_OPERATOR_JURISDICTION).trim();
}

export function getRpcUrls(env: Env, chain: SupportedChain): string[] {
  const override =
    chain === "base"
      ? env.BASE_RPC_URLS
      : chain === "polygon"
        ? env.POLYGON_RPC_URLS
        : env.ETHEREUM_RPC_URLS;

  if (override && override.trim().length > 0) {
    const parsed = override
      .split(",")
      .map((u) => u.trim())
      .filter((u) => u.startsWith("http://") || u.startsWith("https://"));
    if (parsed.length > 0) return parsed;
  }

  return SUPPORTED_CHAINS[chain].defaultRpcUrls;
}

export function resolveTierForAmount(amountBaseUnits: bigint): PricingTierConfig | null {
  if (amountBaseUnits >= PRICING_TIERS.lifetime.minAmountBaseUnits) {
    return PRICING_TIERS.lifetime;
  }
  if (amountBaseUnits >= PRICING_TIERS.team_90d.minAmountBaseUnits) {
    return PRICING_TIERS.team_90d;
  }
  if (amountBaseUnits >= PRICING_TIERS.pro_30d.minAmountBaseUnits) {
    return PRICING_TIERS.pro_30d;
  }
  return null;
}

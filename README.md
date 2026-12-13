# BasePulse — Base Chain Gas & MEV Alert Webhook

Serverless Base L2 gas spike and MEV anomaly webhook API built with TypeScript for **Cloudflare Workers** (100% free tier: 100k requests/day + Cron Triggers + optional Workers KV) and runnable locally with **Node.js**.

## Key Features
- **Live Base Mainnet Gas & MEV Telemetry (`GET /api/v1/snapshot`)**: Queries public Base L2 JSON-RPC (`https://mainnet.base.org` with automatic multi-endpoint failover) to track L2 base fee, rolling 10-block spike ratio, priority tips (median/p90/max), top-of-block Priority Gas Auction (PGA) outliers, and DEX router clustering (Uniswap V3, Aerodrome, 0x, 1inch, Odos).
- **Real-Time Discord, Telegram & Custom HMAC Webhooks**: Rich Discord embeds, Telegram Bot API HTML messages, and HMAC-SHA256 signed JSON webhooks (`X-BasePulse-Signature`) with SSRF protection and per-subscription cooldowns.
- **Direct Non-Custodial USDC Monetization (`POST /api/v1/payments/verify`)**: Verifies ERC-20 USDC `Transfer` logs via public JSON-RPC `eth_getTransactionReceipt` on Base (Chain 8453), Polygon (137), or Ethereum (1) directly to the receive-only payout address (`0xd7e0DB9790F1018B53c497CDF82b09B35C74D767`) and mints stateless HMAC-SHA256 API access tokens (`bp_live_...`).
- **EU / Lithuanian Compliance (`/legal`, `/api/v1/payments/receipt/:txHash`)**: Zero cookies/trackers, GDPR Art. 17 immediate webhook erasure (`DELETE /api/v1/webhooks/:id`), non-custodial MiCA scope disclosure, and verifiable JSON payment receipts for EU/LT accounting.

## Pricing Tiers (Non-Custodial USDC)
| Tier | USDC Amount | Duration | Max Webhooks |
| --- | --- | --- | --- |
| `pro_30d` | 9 USDC | 30 days | 5 |
| `team_90d` | 24 USDC | 90 days | 25 |
| `lifetime` | 79 USDC | 3,650 days (One-Time Mint) | 50 |

Receive-only payout address: `0xd7e0DB9790F1018B53c497CDF82b09B35C74D767`

## Quick Start (Local Node.js)
```bash
npm install
npm test
npm run build
npm start
# Open http://127.0.0.1:8787
```

## Deploy to Cloudflare Workers (€0 Free Tier)
```bash
# Set TOKEN_SIGNING_SECRET once (recommended for production)
CLOUDFLARE_ACCOUNT_ID=<YOUR_ACCOUNT_ID> npx wrangler secret put TOKEN_SIGNING_SECRET

# Optional: create free-tier KV namespace for durable multi-isolate persistence
CLOUDFLARE_ACCOUNT_ID=<YOUR_ACCOUNT_ID> npx wrangler kv namespace create ALERTS_KV

# Deploy Worker + 2-minute Cron Trigger
CLOUDFLARE_ACCOUNT_ID=<YOUR_ACCOUNT_ID> npx wrangler deploy
```

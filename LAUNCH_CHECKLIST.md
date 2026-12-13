# Launch Checklist — Base Chain Gas & MEV Alert Webhook (BasePulse)

## Live Deployment
- **Live Web App & Interactive Portal (GitHub Pages):** https://art4k.github.io/base-chain-gas-mev-alert-webhook/
- **Public GitHub Repository:** https://github.com/Art4k/base-chain-gas-mev-alert-webhook
- **Receive-Only Non-Custodial USDC Payout Address:** `0xd7e0DB9790F1018B53c497CDF82b09B35C74D767`
- **Operating Cost:** €0 / month (GitHub Pages + Cloudflare Workers Free Tier + Public Base/Polygon/Ethereum JSON-RPC)

## Verified Capabilities
- [x] Real-time Base Mainnet (Chain 8453) gas spike & MEV/PGA anomaly telemetry via public JSON-RPC (`https://mainnet.base.org` with failover)
- [x] Non-custodial on-chain ERC-20 USDC transfer verification (`eth_getTransactionReceipt`) supporting Base, Polygon, and Ethereum USDC
- [x] Stateless HMAC-SHA256 API access token minting (`bp_live_...`) for 3 tiers: 9 USDC (30d), 24 USDC (90d), 79 USDC (one-time mint)
- [x] Discord Embed, Telegram Bot API, and HMAC-signed Custom JSON webhook dispatcher with SSRF protection and cooldown deduplication
- [x] EU / Lithuania compliance: zero cookies/trackers, GDPR Art. 17 instant webhook deletion (`DELETE /api/v1/webhooks/:id`), MiCA non-custodial disclosure (`/legal`), and verifiable JSON accounting receipts (`/api/v1/payments/receipt/:txHash`)
- [x] Automated TypeScript build (`npm run build`) and Vitest suite (`npm test` — 4 test files, 9/9 tests passing)

## Local Run Commands
```bash
# Install dependencies
npm install

# Run automated tests
npm test

# Typecheck & compile TypeScript
npm run typecheck && npm run build

# Start standalone Node.js API & Dashboard server locally
npm start
# Open http://127.0.0.1:8787
```

## Optional 1-Command Cloudflare Workers Edge Activation (24/7 Cron Alerts)
`CLOUDFLARE_API_TOKEN` is active in your environment, and Wrangler needs your Cloudflare Account ID (`CLOUDFLARE_ACCOUNT_ID`) to publish the Workers edge script + 2-minute Cron Trigger:

```bash
# 1. Set a random HMAC signing secret on Cloudflare Workers
CLOUDFLARE_ACCOUNT_ID=<YOUR_CLOUDFLARE_ACCOUNT_ID> npx wrangler secret put TOKEN_SIGNING_SECRET

# 2. (Optional) Create free-tier Workers KV namespace for durable multi-isolate webhook storage
CLOUDFLARE_ACCOUNT_ID=<YOUR_CLOUDFLARE_ACCOUNT_ID> npx wrangler kv namespace create ALERTS_KV
# Paste the returned namespace ID into wrangler.toml [[kv_namespaces]]

# 3. Deploy the Cloudflare Worker & 2-minute Cron Trigger
CLOUDFLARE_ACCOUNT_ID=<YOUR_CLOUDFLARE_ACCOUNT_ID> npx wrangler deploy
```

You can also add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` to the GitHub repository's Actions Secrets to auto-deploy the Cloudflare Worker on every push to `main`.

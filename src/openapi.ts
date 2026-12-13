import { ORDERED_PRICING_TIERS, getOwnerPayoutAddress, getServiceName } from "./config.js";
import type { Env } from "./types.js";

export function buildOpenApiSpec(env: Env, origin: string): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    info: {
      title: getServiceName(env),
      version: "1.0.0",
      description:
        "Serverless Base L2 gas spike & MEV anomaly webhook API on Cloudflare Workers with non-custodial USDC monetization and EU/Lithuanian GDPR compliance."
    },
    servers: [{ url: origin }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "BasePulse HMAC Token (bp_live_...)"
        }
      }
    },
    paths: {
      "/api/v1/health": {
        get: {
          summary: "Service health, storage mode & compliance metadata",
          responses: { "200": { description: "Healthy service status" } }
        }
      },
      "/api/v1/pricing": {
        get: {
          summary: "Pricing tiers, supported chains & non-custodial USDC payout address",
          description: `Direct USDC transfers to ${getOwnerPayoutAddress(env)} (${ORDERED_PRICING_TIERS.map((t) => `${t.id}: ${t.priceUsdc} USDC`).join(", ")}).`,
          responses: { "200": { description: "Pricing configuration" } }
        }
      },
      "/api/v1/snapshot": {
        get: {
          summary: "Live Base Mainnet L2 gas metrics & MEV anomaly analysis",
          responses: { "200": { description: "Analyzed latest Base block snapshot" } }
        }
      },
      "/api/v1/payments/verify": {
        post: {
          summary: "Verify on-chain USDC transfer via eth_getTransactionReceipt and mint API access token",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["txHash"],
                  properties: {
                    txHash: { type: "string", pattern: "^0x[0-9a-fA-F]{64}$" },
                    chain: { type: "string", enum: ["base", "polygon", "ethereum"], default: "base" }
                  }
                }
              }
            }
          },
          responses: {
            "200": { description: "Verified payment record and signed API access token" },
            "400": { description: "Invalid transaction or missing matching USDC transfer" },
            "402": { description: "USDC transfer amount below minimum tier" },
            "404": { description: "Transaction not found on-chain" }
          }
        }
      },
      "/api/v1/payments/receipt/{txHash}": {
        get: {
          summary: "Retrieve EU/Lithuanian accounting JSON receipt for a verified USDC txHash",
          parameters: [
            { name: "txHash", in: "path", required: true, schema: { type: "string" } }
          ],
          responses: {
            "200": { description: "Verifiable JSON receipt" },
            "404": { description: "Receipt not found" }
          }
        }
      },
      "/api/v1/webhooks": {
        get: {
          summary: "List active webhook subscriptions for the authenticated payer",
          security: [{ bearerAuth: [] }],
          responses: { "200": { description: "Subscription list" } }
        },
        post: {
          summary: "Register a Discord, Telegram, or Custom HMAC webhook subscription",
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["channel", "url"],
                  properties: {
                    label: { type: "string", example: "Alpha Discord #gas-alerts" },
                    channel: { type: "string", enum: ["discord", "telegram", "custom"] },
                    url: { type: "string", format: "uri" },
                    telegramChatId: { type: "string" },
                    signingSecret: { type: "string" },
                    gasSpikeThresholdGwei: { type: "number", default: 0.25 },
                    priorityFeeThresholdGwei: { type: "number", default: 0.2 },
                    mevScoreThreshold: { type: "number", default: 60 },
                    minCooldownSeconds: { type: "number", default: 300 }
                  }
                }
              }
            }
          },
          responses: { "201": { description: "Created webhook subscription" } }
        }
      },
      "/api/v1/webhooks/{id}": {
        delete: {
          summary: "Delete a webhook subscription (GDPR Art. 17 immediate erasure)",
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } }
          ],
          responses: { "200": { description: "Subscription deleted" } }
        }
      },
      "/api/v1/webhooks/{id}/test": {
        post: {
          summary: "Send a live test alert to a registered webhook using the latest Base snapshot",
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } }
          ],
          responses: { "200": { description: "Delivery attempt result" } }
        }
      },
      "/api/v1/monitor/tick": {
        post: {
          summary: "Trigger an immediate Base block scan & alert evaluation cycle",
          security: [{ bearerAuth: [] }],
          responses: { "200": { description: "Snapshot and delivery summary" } }
        }
      }
    }
  };
}

import { analyzeBaseBlock } from "./analyzer.js";
import { JsonRpcClient, type FetchLike } from "./baseRpc.js";
import {
  buildComplianceMetadata,
  buildPaymentReceiptDocument,
  renderLegalHtml
} from "./compliance.js";
import {
  ORDERED_PRICING_TIERS,
  PRICING_TIERS,
  SUPPORTED_CHAINS,
  getOwnerPayoutAddress,
  getRpcUrls,
  getServiceName
} from "./config.js";
import {
  dispatchWebhookAlert,
  evaluateSubscriptionTriggers,
  validateWebhookUrl
} from "./notifier.js";
import { buildOpenApiSpec } from "./openapi.js";
import {
  PaymentVerificationError,
  mintAccessToken,
  verifyAccessToken,
  verifyUsdcPaymentOnChain
} from "./payments.js";
import { getStore, type AlertStore } from "./store.js";
import type {
  AccessTokenPayload,
  AlertDeliveryResult,
  ChainSnapshot,
  Env,
  SupportedChain,
  WebhookChannel,
  WebhookSubscription
} from "./types.js";
import { renderDashboardHtml } from "./ui.js";

export interface AppDependencies {
  store?: AlertStore;
  fetchImpl?: FetchLike;
  now?: () => Date;
}

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "content-type, authorization"
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...CORS_HEADERS
    }
  });
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...CORS_HEADERS
    }
  });
}

function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get("authorization") || "";
  if (!auth.toLowerCase().startsWith("bearer ")) return null;
  return auth.slice(7).trim();
}

async function parseJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

function sanitizeSubscriptionForClient(sub: WebhookSubscription) {
  return {
    id: sub.id,
    label: sub.label,
    channel: sub.channel,
    urlPreview: maskWebhookUrl(sub.url),
    tier: sub.tier,
    gasSpikeThresholdGwei: sub.gasSpikeThresholdGwei,
    priorityFeeThresholdGwei: sub.priorityFeeThresholdGwei,
    mevScoreThreshold: sub.mevScoreThreshold,
    minCooldownSeconds: sub.minCooldownSeconds,
    enabled: sub.enabled,
    createdAt: sub.createdAt,
    lastTriggeredAt: sub.lastTriggeredAt ?? null,
    triggerCount: sub.triggerCount
  };
}

function maskWebhookUrl(raw: string): string {
  try {
    const u = new URL(raw);
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length > 1) {
      parts[parts.length - 1] = "***";
    }
    return `${u.origin}/${parts.join("/")}`;
  } catch {
    return "***";
  }
}

export async function fetchLiveBaseSnapshot(
  env: Env,
  deps: AppDependencies = {}
): Promise<ChainSnapshot> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ? deps.now() : new Date();
  const baseClient = new JsonRpcClient(getRpcUrls(env, "base"), fetchImpl);

  const [blockRes, feeHistoryRes] = await Promise.all([
    baseClient.getLatestBlockWithTxs(),
    baseClient.getFeeHistory(10, [50, 90]).catch(() => null)
  ]);

  return analyzeBaseBlock(
    blockRes.result,
    feeHistoryRes ? feeHistoryRes.result : null,
    blockRes.endpoint,
    now
  );
}

export async function runMonitoringCycle(
  env: Env,
  deps: AppDependencies = {}
): Promise<{
  snapshot: ChainSnapshot;
  evaluatedSubscriptions: number;
  deliveries: AlertDeliveryResult[];
}> {
  const store = getStore(env, deps.store);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ? deps.now() : new Date();

  const snapshot = await fetchLiveBaseSnapshot(env, deps);
  await store.saveLatestSnapshot(snapshot);

  const subs = await store.listSubscriptions();
  const deliveries: AlertDeliveryResult[] = [];

  for (const sub of subs) {
    const evaluation = evaluateSubscriptionTriggers(sub, snapshot, now);
    if (!evaluation.shouldAlert) {
      continue;
    }

    const result = await dispatchWebhookAlert(sub, snapshot, evaluation.reasons, fetchImpl, false);
    deliveries.push(result);

    if (result.delivered) {
      sub.lastTriggeredAt = now.toISOString();
      sub.triggerCount += 1;
      await store.saveSubscription(sub);
    }
  }

  return {
    snapshot,
    evaluatedSubscriptions: subs.length,
    deliveries
  };
}

async function authenticate(
  request: Request,
  env: Env,
  now: Date
): Promise<AccessTokenPayload | null> {
  const token = extractBearerToken(request);
  if (!token) return null;
  return verifyAccessToken(token, env, Math.floor(now.getTime() / 1000));
}

export function createApp(deps: AppDependencies = {}) {
  return {
    async fetch(request: Request, env: Env = {}): Promise<Response> {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "") || "/";
      const method = request.method.toUpperCase();
      const store = getStore(env, deps.store);
      const fetchImpl = deps.fetchImpl ?? fetch;
      const now = deps.now ? deps.now() : new Date();

      try {
        // Static/UI & Legal routes
        if (method === "GET" && path === "/") {
          return htmlResponse(renderDashboardHtml(env));
        }

        if (method === "GET" && path === "/legal") {
          return htmlResponse(renderLegalHtml(env));
        }

        if (method === "GET" && path === "/openapi.json") {
          return jsonResponse(buildOpenApiSpec(env, url.origin));
        }

        // Health & Compliance
        if (method === "GET" && path === "/api/v1/health") {
          const latest = await store.getLatestSnapshot();
          return jsonResponse({
            status: "ok",
            service: getServiceName(env),
            storageMode: store.getStorageMode(),
            timestamp: now.toISOString(),
            latestCachedBlock: latest?.blockNumber ?? null,
            compliance: buildComplianceMetadata(env)
          });
        }

        // Pricing & USDC Payment Instructions
        if (method === "GET" && path === "/api/v1/pricing") {
          return jsonResponse({
            service: getServiceName(env),
            payoutAddress: getOwnerPayoutAddress(env),
            custodial: false,
            chains: Object.values(SUPPORTED_CHAINS).map((c) => ({
              id: c.id,
              name: c.name,
              chainId: c.chainId,
              usdcContract: c.usdcAddress,
              usdcDecimals: c.usdcDecimals,
              explorerBaseUrl: c.explorerBaseUrl
            })),
            tiers: ORDERED_PRICING_TIERS.map((t) => ({
              id: t.id,
              name: t.name,
              priceUsdc: t.priceUsdc,
              durationDays: t.durationDays,
              maxWebhooks: t.maxWebhooks,
              description: t.description,
              features: t.features
            }))
          });
        }

        // Live Base Gas & MEV Snapshot (Free tier)
        if (method === "GET" && path === "/api/v1/snapshot") {
          const snapshot = await fetchLiveBaseSnapshot(env, deps);
          await store.saveLatestSnapshot(snapshot);
          return jsonResponse(snapshot);
        }

        // Verify on-chain USDC payment & mint signed API access token
        if (method === "POST" && path === "/api/v1/payments/verify") {
          const body = await parseJsonBody<{ txHash?: string; chain?: string }>(request);
          if (!body || typeof body.txHash !== "string") {
            return jsonResponse({ error: "Request body must include { txHash, chain? }." }, 400);
          }

          const chain = ((body.chain || "base").toLowerCase().trim()) as SupportedChain;
          if (!(chain in SUPPORTED_CHAINS)) {
            return jsonResponse(
              { error: `Unsupported chain '${body.chain}'. Use base, polygon, or ethereum.` },
              400
            );
          }

          const normalizedHash = body.txHash.trim().toLowerCase();
          const existing = await store.getPayment(normalizedHash);
          if (existing) {
            const tierCfg = PRICING_TIERS[existing.tier];
            const accessToken = await mintAccessToken(existing, tierCfg.maxWebhooks, env);
            return jsonResponse({
              verified: true,
              alreadyRecorded: true,
              payment: existing,
              accessToken,
              receiptUrl: `${url.origin}/api/v1/payments/receipt/${existing.txHash}`
            });
          }

          const rpcClient = new JsonRpcClient(getRpcUrls(env, chain), fetchImpl);
          const payment = await verifyUsdcPaymentOnChain(normalizedHash, chain, rpcClient, env, now);
          await store.savePayment(payment);

          const tierCfg = PRICING_TIERS[payment.tier];
          const accessToken = await mintAccessToken(payment, tierCfg.maxWebhooks, env);

          return jsonResponse({
            verified: true,
            alreadyRecorded: false,
            payment,
            accessToken,
            receiptUrl: `${url.origin}/api/v1/payments/receipt/${payment.txHash}`
          });
        }

        // EU / Lithuanian Payment Receipt endpoint
        const receiptMatch = path.match(/^\/api\/v1\/payments\/receipt\/(0x[0-9a-fA-F]{64})$/);
        if (method === "GET" && receiptMatch) {
          const txHash = receiptMatch[1].toLowerCase();
          const record = await store.getPayment(txHash);
          if (!record) {
            return jsonResponse({ error: "Payment receipt not found. Verify your txHash first." }, 404);
          }
          return jsonResponse(buildPaymentReceiptDocument(record, env));
        }

        // Authenticated Webhook CRUD
        if (path === "/api/v1/webhooks" && (method === "GET" || method === "POST")) {
          const auth = await authenticate(request, env, now);
          if (!auth) {
            return jsonResponse(
              {
                error:
                  "Missing or expired Bearer access token. Mint a token via POST /api/v1/payments/verify."
              },
              401
            );
          }

          if (method === "GET") {
            const subs = await store.listSubscriptionsByOwner(auth.sub);
            return jsonResponse({
              ownerAddress: auth.sub,
              tier: auth.tier,
              maxWebhooks: auth.maxWebhooks,
              expiresAt: new Date(auth.exp * 1000).toISOString(),
              subscriptions: subs.map(sanitizeSubscriptionForClient)
            });
          }

          // POST /api/v1/webhooks
          const existingSubs = await store.listSubscriptionsByOwner(auth.sub);
          if (existingSubs.length >= auth.maxWebhooks) {
            return jsonResponse(
              {
                error: `Webhook limit reached (${auth.maxWebhooks} max for tier '${auth.tier}'). Delete an existing webhook or upgrade.`
              },
              403
            );
          }

          const body = await parseJsonBody<{
            label?: string;
            channel?: WebhookChannel;
            url?: string;
            telegramChatId?: string;
            signingSecret?: string;
            gasSpikeThresholdGwei?: number;
            priorityFeeThresholdGwei?: number;
            mevScoreThreshold?: number;
            minCooldownSeconds?: number;
          }>(request);

          if (!body || !body.channel || !body.url) {
            return jsonResponse({ error: "Fields 'channel' and 'url' are required." }, 400);
          }

          if (!["discord", "telegram", "custom"].includes(body.channel)) {
            return jsonResponse({ error: "Channel must be 'discord', 'telegram', or 'custom'." }, 400);
          }

          const urlCheck = validateWebhookUrl(body.url, body.channel);
          if (!urlCheck.ok) {
            return jsonResponse({ error: urlCheck.error }, 400);
          }

          if (
            body.channel === "telegram" &&
            urlCheck.url.includes("api.telegram.org") &&
            (!body.telegramChatId || !body.telegramChatId.trim())
          ) {
            return jsonResponse(
              { error: "Field 'telegramChatId' is required when using api.telegram.org." },
              400
            );
          }

          const gasSpikeThresholdGwei = clampNumber(body.gasSpikeThresholdGwei, 0.25, 0.001, 500);
          const priorityFeeThresholdGwei = clampNumber(body.priorityFeeThresholdGwei, 0.2, 0.001, 500);
          const mevScoreThreshold = clampNumber(body.mevScoreThreshold, 60, 10, 100);
          const minCooldownSeconds = clampNumber(body.minCooldownSeconds, 300, 30, 86400);

          const sub: WebhookSubscription = {
            id: `wh_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
            ownerAddress: auth.sub,
            txHash: auth.txHash,
            tier: auth.tier,
            label: (body.label || "Base Alert").trim().slice(0, 80),
            channel: body.channel,
            url: urlCheck.url,
            telegramChatId: body.telegramChatId?.trim(),
            signingSecret: body.signingSecret?.trim(),
            gasSpikeThresholdGwei,
            priorityFeeThresholdGwei,
            mevScoreThreshold,
            minCooldownSeconds,
            enabled: true,
            createdAt: now.toISOString(),
            triggerCount: 0
          };

          await store.saveSubscription(sub);
          return jsonResponse(
            {
              created: true,
              subscription: sanitizeSubscriptionForClient(sub)
            },
            201
          );
        }

        // Delete webhook (GDPR Art. 17 right to erasure)
        const deleteMatch = path.match(/^\/api\/v1\/webhooks\/([a-zA-Z0-9_-]+)$/);
        if (method === "DELETE" && deleteMatch) {
          const auth = await authenticate(request, env, now);
          if (!auth) {
            return jsonResponse({ error: "Unauthorized" }, 401);
          }
          const deleted = await store.deleteSubscription(deleteMatch[1], auth.sub);
          if (!deleted) {
            return jsonResponse({ error: "Webhook subscription not found." }, 404);
          }
          return jsonResponse({
            deleted: true,
            id: deleteMatch[1],
            gdprErasureConfirmed: true
          });
        }

        // Send live test webhook alert
        const testMatch = path.match(/^\/api\/v1\/webhooks\/([a-zA-Z0-9_-]+)\/test$/);
        if (method === "POST" && testMatch) {
          const auth = await authenticate(request, env, now);
          if (!auth) {
            return jsonResponse({ error: "Unauthorized" }, 401);
          }
          const sub = await store.getSubscription(testMatch[1]);
          if (!sub || sub.ownerAddress.toLowerCase() !== auth.sub.toLowerCase()) {
            return jsonResponse({ error: "Webhook subscription not found." }, 404);
          }
          const snapshot = await fetchLiveBaseSnapshot(env, deps);
          const delivery = await dispatchWebhookAlert(
            sub,
            snapshot,
            ["Manual test alert triggered by subscription owner"],
            fetchImpl,
            true
          );
          return jsonResponse({
            ok: delivery.delivered,
            blockNumber: snapshot.blockNumber,
            delivery
          });
        }

        // On-demand monitor tick (for authenticated holders or cron admin)
        if (method === "POST" && path === "/api/v1/monitor/tick") {
          const auth = await authenticate(request, env, now);
          const adminHeader = request.headers.get("x-cron-admin-key");
          const isAdmin =
            Boolean(env.CRON_ADMIN_KEY) && adminHeader === env.CRON_ADMIN_KEY;
          if (!auth && !isAdmin) {
            return jsonResponse({ error: "Unauthorized" }, 401);
          }

          const cycle = await runMonitoringCycle(env, deps);
          return jsonResponse(cycle);
        }

        return jsonResponse(
          {
            error: "Route not found",
            docs: `${url.origin}/openapi.json`
          },
          404
        );
      } catch (err) {
        if (err instanceof PaymentVerificationError) {
          return jsonResponse({ error: err.message, code: err.code }, err.statusCode);
        }
        const message = err instanceof Error ? err.message : "Internal server error";
        return jsonResponse({ error: message }, 500);
      }
    },

    async scheduled(_controller: ScheduledController, env: Env = {}): Promise<void> {
      await runMonitoringCycle(env, deps);
    }
  };
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

const defaultApp = createApp();

export default defaultApp;

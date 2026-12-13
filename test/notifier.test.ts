import { describe, expect, it } from "vitest";
import {
  buildDiscordPayload,
  buildTelegramPayload,
  dispatchWebhookAlert,
  evaluateSubscriptionTriggers,
  validateWebhookUrl
} from "../src/notifier.js";
import type { ChainSnapshot, WebhookSubscription } from "../src/types.js";

const SAMPLE_SNAPSHOT: ChainSnapshot = {
  chain: "base",
  chainId: 8453,
  blockNumber: 25123456,
  blockHash: "0x" + "11".repeat(32),
  blockTimestamp: "2026-12-13T20:00:00.000Z",
  analyzedAt: "2026-12-13T20:00:01.000Z",
  txCount: 84,
  rpcEndpoint: "https://mainnet.base.org",
  gas: {
    baseFeeGwei: 0.72,
    baselineBaseFeeGwei: 0.12,
    baseFeeSpikeRatio: 6,
    medianPriorityFeeGwei: 0.03,
    p90PriorityFeeGwei: 0.45,
    maxPriorityFeeGwei: 2.1,
    gasUsed: 52_000_000,
    gasLimit: 60_000_000,
    gasUtilizationPct: 86.67,
    estimatedSwapCostGwei: 135_000
  },
  mev: {
    score: 78,
    severity: "high",
    signals: ["Extreme top-of-block PGA bid (2.1 Gwei, 70x block median)"],
    topOfBlockRatio: 70,
    highTipTxCount: 4,
    dexClusterCount: 1,
    outliers: [
      {
        hash: "0x" + "22".repeat(32),
        index: 1,
        from: "0x" + "33".repeat(20),
        to: "0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad",
        protocolLabel: "Uniswap Universal Router",
        priorityFeeGwei: 2.1,
        ratioToMedian: 70
      }
    ],
    clusters: []
  },
  alertRecommended: true,
  alertReasons: ["Gas spike: base fee 0.72 Gwei (6x baseline)"]
};

describe("webhook validation, cooldowns, formatting & HMAC delivery", () => {
  it("blocks SSRF localhost/private IP and non-HTTPS webhook URLs", () => {
    expect(validateWebhookUrl("http://discord.com/api/webhooks/1/a", "discord").ok).toBe(false);
    expect(validateWebhookUrl("https://127.0.0.1/hook", "custom").ok).toBe(false);
    expect(validateWebhookUrl("https://169.254.169.254/latest/meta-data", "custom").ok).toBe(false);
    expect(validateWebhookUrl("https://192.168.1.50/hook", "custom").ok).toBe(false);
    expect(validateWebhookUrl("https://localhost/hook", "custom").ok).toBe(false);
    expect(validateWebhookUrl("https://example.com/not-discord", "discord").ok).toBe(false);

    expect(validateWebhookUrl("https://discord.com/api/webhooks/123456/secretToken", "discord").ok).toBe(true);
    expect(validateWebhookUrl("https://api.telegram.org/bot123:abc/sendMessage", "telegram").ok).toBe(true);
    expect(validateWebhookUrl("https://alerts.tradingbot.example/basepulse", "custom").ok).toBe(true);
  });

  it("evaluates thresholds and enforces cooldown deduplication", () => {
    const sub: WebhookSubscription = {
      id: "wh_1",
      ownerAddress: "0x1111111111111111111111111111111111111111",
      txHash: "0x" + "aa".repeat(32),
      tier: "pro_30d",
      label: "Alpha Discord",
      channel: "discord",
      url: "https://discord.com/api/webhooks/123/abc",
      gasSpikeThresholdGwei: 0.5,
      priorityFeeThresholdGwei: 0.5,
      mevScoreThreshold: 70,
      minCooldownSeconds: 300,
      enabled: true,
      createdAt: "2026-12-13T19:00:00.000Z",
      triggerCount: 0
    };

    const t1 = new Date("2026-12-13T20:00:01.000Z");
    const first = evaluateSubscriptionTriggers(sub, SAMPLE_SNAPSHOT, t1);
    expect(first.shouldAlert).toBe(true);
    expect(first.reasons.length).toBe(3);

    // Within cooldown window (60s < 300s)
    sub.lastTriggeredAt = t1.toISOString();
    const second = evaluateSubscriptionTriggers(sub, SAMPLE_SNAPSHOT, new Date("2026-12-13T20:01:01.000Z"));
    expect(second.shouldAlert).toBe(false);
    expect(second.skippedCooldown).toBe(true);

    // After cooldown window (301s >= 300s)
    const third = evaluateSubscriptionTriggers(sub, SAMPLE_SNAPSHOT, new Date("2026-12-13T20:05:02.000Z"));
    expect(third.shouldAlert).toBe(true);
  });

  it("formats Discord/Telegram payloads and attaches HMAC-SHA256 signature for custom webhooks", async () => {
    const discord = buildDiscordPayload(SAMPLE_SNAPSHOT, ["Base fee spike"], "Discord Room");
    expect(Array.isArray(discord.embeds)).toBe(true);

    const tg = buildTelegramPayload(SAMPLE_SNAPSHOT, ["MEV score 78"], "TG Room", "-100999");
    expect(tg.chat_id).toBe("-100999");
    expect(String(tg.text)).toContain("#25123456");

    let capturedHeaders: Record<string, string> = {};
    const mockFetch = async (_url: string | URL | Request, init?: RequestInit) => {
      capturedHeaders = (init?.headers || {}) as Record<string, string>;
      return new Response("ok", { status: 200 });
    };

    const customSub: WebhookSubscription = {
      id: "wh_custom",
      ownerAddress: "0x1111111111111111111111111111111111111111",
      txHash: "0x" + "bb".repeat(32),
      tier: "team_90d",
      label: "Trading Bot",
      channel: "custom",
      url: "https://bot.example.org/base-alerts",
      signingSecret: "my-bot-webhook-secret",
      gasSpikeThresholdGwei: 0.2,
      priorityFeeThresholdGwei: 0.2,
      mevScoreThreshold: 50,
      minCooldownSeconds: 60,
      enabled: true,
      createdAt: "2026-12-13T19:00:00.000Z",
      triggerCount: 0
    };

    const res = await dispatchWebhookAlert(customSub, SAMPLE_SNAPSHOT, ["Gas spike"], mockFetch);
    expect(res.delivered).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(capturedHeaders["x-basepulse-signature"]).toMatch(/^sha256=[0-9a-f]{64}$/);
  });
});

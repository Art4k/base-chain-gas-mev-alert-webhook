import { computeHmacHex } from "./payments.js";
import type {
  AlertDeliveryResult,
  ChainSnapshot,
  WebhookChannel,
  WebhookSubscription
} from "./types.js";
import type { FetchLike } from "./baseRpc.js";

const PRIVATE_IPV4_PATTERNS = [
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./
];

export function validateWebhookUrl(rawUrl: string, channel: WebhookChannel): { ok: true; url: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "Webhook URL is not a valid URL." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Webhook URL must use HTTPS." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::1" ||
    host === "[::1]" ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("fe80") ||
    PRIVATE_IPV4_PATTERNS.some((re) => re.test(host))
  ) {
    return { ok: false, error: "Webhook URL cannot point to localhost or private network addresses." };
  }

  if (channel === "discord") {
    const allowedDiscordHost =
      host === "discord.com" ||
      host === "discordapp.com" ||
      host === "canary.discord.com" ||
      host === "ptb.discord.com";
    if (!allowedDiscordHost || !parsed.pathname.includes("/api/webhooks/")) {
      return {
        ok: false,
        error: "Discord webhook URL must be https://discord.com/api/webhooks/<id>/<token>."
      };
    }
  }

  if (channel === "telegram") {
    if (host === "api.telegram.org" && !parsed.pathname.includes("/sendMessage")) {
      return {
        ok: false,
        error: "Telegram Bot API URL must point to https://api.telegram.org/bot<TOKEN>/sendMessage."
      };
    }
  }

  return { ok: true, url: parsed.toString() };
}

export function evaluateSubscriptionTriggers(
  sub: WebhookSubscription,
  snapshot: ChainSnapshot,
  now = new Date()
): { shouldAlert: boolean; reasons: string[]; skippedCooldown: boolean } {
  if (!sub.enabled) {
    return { shouldAlert: false, reasons: [], skippedCooldown: false };
  }

  const reasons: string[] = [];
  if (snapshot.gas.baseFeeGwei >= sub.gasSpikeThresholdGwei) {
    reasons.push(
      `Base fee ${snapshot.gas.baseFeeGwei} Gwei >= threshold ${sub.gasSpikeThresholdGwei} Gwei`
    );
  }
  if (snapshot.gas.maxPriorityFeeGwei >= sub.priorityFeeThresholdGwei) {
    reasons.push(
      `Max priority tip ${snapshot.gas.maxPriorityFeeGwei} Gwei >= threshold ${sub.priorityFeeThresholdGwei} Gwei`
    );
  }
  if (snapshot.mev.score >= sub.mevScoreThreshold) {
    reasons.push(
      `MEV anomaly score ${snapshot.mev.score}/100 >= threshold ${sub.mevScoreThreshold}`
    );
  }

  if (reasons.length === 0) {
    return { shouldAlert: false, reasons: [], skippedCooldown: false };
  }

  if (sub.lastTriggeredAt) {
    const elapsedSec = (now.getTime() - new Date(sub.lastTriggeredAt).getTime()) / 1000;
    if (elapsedSec < sub.minCooldownSeconds) {
      return { shouldAlert: false, reasons, skippedCooldown: true };
    }
  }

  return { shouldAlert: true, reasons, skippedCooldown: false };
}

function severityColor(severity: ChainSnapshot["mev"]["severity"]): number {
  switch (severity) {
    case "critical":
      return 0xef4444; // red
    case "high":
      return 0xf97316; // orange
    case "elevated":
      return 0xeab308; // amber
    default:
      return 0x22c55e; // green
  }
}

export function buildDiscordPayload(
  snapshot: ChainSnapshot,
  reasons: string[],
  label: string,
  isTest = false
): Record<string, unknown> {
  const topOutlier = snapshot.mev.outliers[0];
  const blockUrl = `https://basescan.org/block/${snapshot.blockNumber}`;

  const fields = [
    {
      name: "Base Fee (L2)",
      value: `**${snapshot.gas.baseFeeGwei} Gwei** (${snapshot.gas.baseFeeSpikeRatio}x baseline)`,
      inline: true
    },
    {
      name: "Priority Tip (Med / Max)",
      value: `${snapshot.gas.medianPriorityFeeGwei} / **${snapshot.gas.maxPriorityFeeGwei} Gwei**`,
      inline: true
    },
    {
      name: "MEV Anomaly Score",
      value: `**${snapshot.mev.score}/100** (${snapshot.mev.severity.toUpperCase()})`,
      inline: true
    },
    {
      name: "Block Utilization",
      value: `${snapshot.gas.gasUtilizationPct}% (${snapshot.txCount} txs)`,
      inline: true
    },
    {
      name: "Triggered Conditions",
      value: reasons.length ? reasons.map((r) => `• ${r}`).join("\n") : "• Manual test alert",
      inline: false
    }
  ];

  if (topOutlier) {
    const targetName = topOutlier.protocolLabel || (topOutlier.to ? `${topOutlier.to.slice(0, 10)}…` : "Contract Creation");
    fields.push({
      name: "Top PGA Outlier Tx",
      value: `[\`${topOutlier.hash.slice(0, 14)}…\`](https://basescan.org/tx/${topOutlier.hash}) • **${topOutlier.priorityFeeGwei} Gwei** (${topOutlier.ratioToMedian}x median) → ${targetName}`,
      inline: false
    });
  }

  return {
    username: "BasePulse Gas & MEV Monitor",
    embeds: [
      {
        title: `${isTest ? "[TEST] " : ""}Base Mainnet Alert — Block #${snapshot.blockNumber}`,
        url: blockUrl,
        description: `Subscription: **${label}**\n${snapshot.mev.signals.slice(0, 3).map((s) => `▸ ${s}`).join("\n")}`,
        color: severityColor(snapshot.mev.severity),
        fields,
        footer: {
          text: "BasePulse • Non-Custodial Base L2 Telemetry • Informational only, not financial advice"
        },
        timestamp: snapshot.analyzedAt
      }
    ]
  };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function buildTelegramPayload(
  snapshot: ChainSnapshot,
  reasons: string[],
  label: string,
  chatId?: string,
  isTest = false
): Record<string, unknown> {
  const lines = [
    `<b>${isTest ? "[TEST] " : ""}⚡ Base Mainnet Gas &amp; MEV Alert</b>`,
    `Subscription: <b>${escapeHtml(label)}</b>`,
    `Block: <a href="https://basescan.org/block/${snapshot.blockNumber}">#${snapshot.blockNumber}</a> (${snapshot.txCount} txs)`,
    `• Base Fee: <b>${snapshot.gas.baseFeeGwei} Gwei</b> (${snapshot.gas.baseFeeSpikeRatio}x baseline)`,
    `• Priority Tip: ${snapshot.gas.medianPriorityFeeGwei} Gwei median / <b>${snapshot.gas.maxPriorityFeeGwei} Gwei</b> max`,
    `• MEV Score: <b>${snapshot.mev.score}/100</b> (${snapshot.mev.severity.toUpperCase()})`,
    `• Gas Utilization: ${snapshot.gas.gasUtilizationPct}%`,
    "",
    `<b>Triggers:</b>`,
    ...(reasons.length ? reasons.map((r) => `• ${escapeHtml(r)}`) : ["• Manual test alert"])
  ];

  const topOutlier = snapshot.mev.outliers[0];
  if (topOutlier) {
    lines.push(
      "",
      `Top Outlier: <a href="https://basescan.org/tx/${topOutlier.hash}">${topOutlier.hash.slice(0, 14)}…</a> (${topOutlier.priorityFeeGwei} Gwei)`
    );
  }

  const payload: Record<string, unknown> = {
    text: lines.join("\n"),
    parse_mode: "HTML",
    disable_web_page_preview: true
  };

  if (chatId) {
    payload.chat_id = chatId;
  }

  return payload;
}

export function buildCustomJsonPayload(
  snapshot: ChainSnapshot,
  reasons: string[],
  sub: Pick<WebhookSubscription, "id" | "label" | "tier">,
  isTest = false
): Record<string, unknown> {
  return {
    event: isTest ? "base.alert.test" : "base.alert.triggered",
    sentAt: new Date().toISOString(),
    subscription: {
      id: sub.id,
      label: sub.label,
      tier: sub.tier
    },
    reasons,
    snapshot
  };
}

export async function dispatchWebhookAlert(
  sub: WebhookSubscription,
  snapshot: ChainSnapshot,
  reasons: string[],
  fetchImpl: FetchLike = fetch,
  isTest = false
): Promise<AlertDeliveryResult> {
  const validation = validateWebhookUrl(sub.url, sub.channel);
  if (!validation.ok) {
    return {
      subscriptionId: sub.id,
      channel: sub.channel,
      delivered: false,
      reason: validation.error,
      triggeredReasons: reasons
    };
  }

  let payload: Record<string, unknown>;
  if (sub.channel === "discord") {
    payload = buildDiscordPayload(snapshot, reasons, sub.label, isTest);
  } else if (sub.channel === "telegram") {
    payload = buildTelegramPayload(snapshot, reasons, sub.label, sub.telegramChatId, isTest);
  } else {
    payload = buildCustomJsonPayload(snapshot, reasons, sub, isTest);
  }

  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "user-agent": "BasePulse-Webhook/1.0"
  };

  if (sub.channel === "custom" && sub.signingSecret) {
    const signature = await computeHmacHex(sub.signingSecret, body);
    headers["x-basepulse-signature"] = `sha256=${signature}`;
  }

  try {
    const res = await fetchImpl(validation.url, {
      method: "POST",
      headers,
      body
    });

    return {
      subscriptionId: sub.id,
      channel: sub.channel,
      delivered: res.ok,
      statusCode: res.status,
      reason: res.ok ? undefined : `Upstream returned HTTP ${res.status}`,
      triggeredReasons: reasons
    };
  } catch (err) {
    return {
      subscriptionId: sub.id,
      channel: sub.channel,
      delivered: false,
      reason: err instanceof Error ? err.message : String(err),
      triggeredReasons: reasons
    };
  }
}

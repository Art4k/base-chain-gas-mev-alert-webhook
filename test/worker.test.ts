import { describe, expect, it } from "vitest";
import { createApp } from "../src/index.js";
import {
  DEFAULT_OWNER_PAYOUT_ADDRESS,
  ERC20_TRANSFER_TOPIC,
  SUPPORTED_CHAINS
} from "../src/config.js";
import { addressToTopic } from "../src/payments.js";
import { MemoryAlertStore } from "../src/store.js";
import type { Env, RpcBlock, RpcFeeHistory, RpcTransactionReceipt } from "../src/types.js";

const PAYER = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const TX_HASH = "0x" + "7f".repeat(32);

function gweiHex(gwei: number): string {
  return "0x" + BigInt(Math.round(gwei * 1e9)).toString(16);
}

const SPIKE_BLOCK: RpcBlock = {
  number: "0x17d7900",
  hash: "0x" + "cc".repeat(32),
  parentHash: "0x" + "bb".repeat(32),
  timestamp: "0x675b8100",
  gasLimit: "0x" + (60_000_000).toString(16),
  gasUsed: "0x" + (55_000_000).toString(16),
  baseFeePerGas: gweiHex(0.65),
  transactions: [
    {
      hash: "0x" + "01".repeat(32),
      from: PAYER,
      to: "0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad",
      value: "0x0",
      gas: "0x30d40",
      maxPriorityFeePerGas: gweiHex(1.8),
      maxFeePerGas: gweiHex(2.6),
      transactionIndex: "0x1",
      type: "0x2"
    },
    {
      hash: "0x" + "02".repeat(32),
      from: PAYER,
      to: "0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad",
      value: "0x0",
      gas: "0x30d40",
      maxPriorityFeePerGas: gweiHex(0.02),
      maxFeePerGas: gweiHex(0.8),
      transactionIndex: "0x2",
      type: "0x2"
    }
  ]
};

const FEE_HISTORY: RpcFeeHistory = {
  oldestBlock: "0x17d78f6",
  baseFeePerGas: [...Array(10).fill(gweiHex(0.1)), gweiHex(0.65)],
  gasUsedRatio: Array(10).fill(0.5)
};

const USDC_RECEIPT: RpcTransactionReceipt = {
  transactionHash: TX_HASH,
  blockNumber: "0x17d78ff",
  blockHash: "0x" + "dd".repeat(32),
  from: PAYER,
  to: SUPPORTED_CHAINS.base.usdcAddress,
  status: "0x1",
  logs: [
    {
      address: SUPPORTED_CHAINS.base.usdcAddress,
      topics: [
        ERC20_TRANSFER_TOPIC,
        addressToTopic(PAYER),
        addressToTopic(DEFAULT_OWNER_PAYOUT_ADDRESS)
      ],
      data: `0x${(9_000_000n).toString(16).padStart(64, "0")}`,
      blockNumber: "0x17d78ff",
      transactionHash: TX_HASH,
      logIndex: "0x0"
    }
  ]
};

describe("BasePulse Worker end-to-end flow", () => {
  it("serves dashboard, OpenAPI, EU legal page, verifies USDC payment, manages webhooks, and fires cron alert", async () => {
    const dispatchedWebhooks: Array<{ url: string; body: unknown }> = [];

    const mockFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const targetUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (targetUrl.startsWith("https://discord.com/api/webhooks/")) {
        dispatchedWebhooks.push({ url: targetUrl, body: JSON.parse(String(init?.body || "{}")) });
        return new Response("", { status: 204 });
      }

      const rpcBody = JSON.parse(String(init?.body || "{}")) as { id: number; method: string };
      let result: unknown = null;
      if (rpcBody.method === "eth_getBlockByNumber") result = SPIKE_BLOCK;
      else if (rpcBody.method === "eth_feeHistory") result = FEE_HISTORY;
      else if (rpcBody.method === "eth_getTransactionReceipt") result = USDC_RECEIPT;
      else if (rpcBody.method === "eth_blockNumber") result = "0x17d7905";

      return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpcBody.id, result }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };

    const store = new MemoryAlertStore();
    const env: Env = {
      OWNER_PAYOUT_ADDRESS: DEFAULT_OWNER_PAYOUT_ADDRESS,
      TOKEN_SIGNING_SECRET: "integration-test-secret-key-2026",
      BASE_RPC_URLS: "https://mock-base-rpc.local"
    };
    const app = createApp({
      store,
      fetchImpl: mockFetch,
      now: () => new Date("2026-12-13T20:10:00.000Z")
    });

    // 1. Dashboard UI, Legal page, OpenAPI, Health & Pricing
    const homeRes = await app.fetch(new Request("https://basepulse.workers.dev/"), env);
    expect(homeRes.status).toBe(200);
    expect(await homeRes.text()).toContain(DEFAULT_OWNER_PAYOUT_ADDRESS);

    const legalRes = await app.fetch(new Request("https://basepulse.workers.dev/legal"), env);
    expect(legalRes.status).toBe(200);
    expect(await legalRes.text()).toContain("GDPR");

    const openapiRes = await app.fetch(new Request("https://basepulse.workers.dev/openapi.json"), env);
    expect(openapiRes.status).toBe(200);
    const spec = (await openapiRes.json()) as { openapi: string };
    expect(spec.openapi).toBe("3.1.0");

    const healthRes = await app.fetch(new Request("https://basepulse.workers.dev/api/v1/health"), env);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; compliance: { gdpr: { cookiesUsed: boolean } } };
    expect(health.status).toBe("ok");
    expect(health.compliance.gdpr.cookiesUsed).toBe(false);

    // 2. Public Snapshot
    const snapRes = await app.fetch(new Request("https://basepulse.workers.dev/api/v1/snapshot"), env);
    expect(snapRes.status).toBe(200);
    const snap = (await snapRes.json()) as { gas: { baseFeeGwei: number }; alertRecommended: boolean };
    expect(snap.gas.baseFeeGwei).toBe(0.65);
    expect(snap.alertRecommended).toBe(true);

    // 3. Unauthenticated webhook access rejected
    const unauthRes = await app.fetch(new Request("https://basepulse.workers.dev/api/v1/webhooks"), env);
    expect(unauthRes.status).toBe(401);

    // 4. Verify on-chain USDC payment & mint access token
    const verifyRes = await app.fetch(
      new Request("https://basepulse.workers.dev/api/v1/payments/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ txHash: TX_HASH, chain: "base" })
      }),
      env
    );
    expect(verifyRes.status).toBe(200);
    const verifyJson = (await verifyRes.json()) as {
      verified: boolean;
      accessToken: string;
      payment: { tier: string; receiptId: string };
    };
    expect(verifyJson.verified).toBe(true);
    expect(verifyJson.payment.tier).toBe("pro_30d");

    // 5. Retrieve EU/LT JSON payment receipt
    const receiptRes = await app.fetch(
      new Request(`https://basepulse.workers.dev/api/v1/payments/receipt/${TX_HASH}`),
      env
    );
    expect(receiptRes.status).toBe(200);
    const receiptDoc = (await receiptRes.json()) as { receiptId: string; settlement: { amountUsdc: number } };
    expect(receiptDoc.receiptId).toBe(verifyJson.payment.receiptId);
    expect(receiptDoc.settlement.amountUsdc).toBe(9);

    // 6. Register Discord webhook
    const createRes = await app.fetch(
      new Request("https://basepulse.workers.dev/api/v1/webhooks", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${verifyJson.accessToken}`
        },
        body: JSON.stringify({
          label: "Base Alpha Discord",
          channel: "discord",
          url: "https://discord.com/api/webhooks/987654321/mock-token",
          gasSpikeThresholdGwei: 0.25,
          priorityFeeThresholdGwei: 0.5,
          mevScoreThreshold: 40
        })
      }),
      env
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { subscription: { id: string } };
    const subId = created.subscription.id;

    // 7. Scheduled Cloudflare Cron tick triggers Discord webhook delivery
    await app.scheduled({} as ScheduledController, env);
    expect(dispatchedWebhooks.length).toBe(1);
    expect(dispatchedWebhooks[0].url).toBe("https://discord.com/api/webhooks/987654321/mock-token");

    // 8. Delete webhook (GDPR Art. 17 erasure)
    const delRes = await app.fetch(
      new Request(`https://basepulse.workers.dev/api/v1/webhooks/${subId}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${verifyJson.accessToken}` }
      }),
      env
    );
    expect(delRes.status).toBe(200);
    const delJson = (await delRes.json()) as { gdprErasureConfirmed: boolean };
    expect(delJson.gdprErasureConfirmed).toBe(true);

    // Confirm list is now empty
    const listRes = await app.fetch(
      new Request("https://basepulse.workers.dev/api/v1/webhooks", {
        headers: { authorization: `Bearer ${verifyJson.accessToken}` }
      }),
      env
    );
    const listJson = (await listRes.json()) as { subscriptions: unknown[] };
    expect(listJson.subscriptions.length).toBe(0);
  });
});

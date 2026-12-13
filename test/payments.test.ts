import { describe, expect, it } from "vitest";
import { JsonRpcClient } from "../src/baseRpc.js";
import {
  DEFAULT_OWNER_PAYOUT_ADDRESS,
  ERC20_TRANSFER_TOPIC,
  SUPPORTED_CHAINS
} from "../src/config.js";
import {
  PaymentVerificationError,
  addressToTopic,
  mintAccessToken,
  verifyAccessToken,
  verifyUsdcPaymentOnChain
} from "../src/payments.js";
import type { Env, RpcTransactionReceipt } from "../src/types.js";

const PAYER = "0x1111111111111111111111111111111111111111";
const VALID_TX_HASH = "0x" + "9a".repeat(32);

function makeMockRpcFetch(receipt: RpcTransactionReceipt | null, latestBlockHex = "0x100") {
  return async (_url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body || "{}")) as { id: number; method: string };
    if (body.method === "eth_getTransactionReceipt") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: receipt }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    if (body.method === "eth_blockNumber") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: latestBlockHex }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    throw new Error(`Unexpected RPC method: ${body.method}`);
  };
}

function makeUsdcReceipt(
  amountBaseUnits: bigint,
  options: {
    status?: string;
    tokenContract?: string;
    recipient?: string;
    blockNumberHex?: string;
  } = {}
): RpcTransactionReceipt {
  return {
    transactionHash: VALID_TX_HASH,
    blockNumber: options.blockNumberHex ?? "0xf0",
    blockHash: "0x" + "aa".repeat(32),
    from: PAYER,
    to: options.tokenContract ?? SUPPORTED_CHAINS.base.usdcAddress,
    status: options.status ?? "0x1",
    logs: [
      {
        address: options.tokenContract ?? SUPPORTED_CHAINS.base.usdcAddress,
        topics: [
          ERC20_TRANSFER_TOPIC,
          addressToTopic(PAYER),
          addressToTopic(options.recipient ?? DEFAULT_OWNER_PAYOUT_ADDRESS)
        ],
        data: `0x${amountBaseUnits.toString(16).padStart(64, "0")}`,
        blockNumber: options.blockNumberHex ?? "0xf0",
        transactionHash: VALID_TX_HASH,
        logIndex: "0x0"
      }
    ]
  };
}

const TEST_ENV: Env = {
  OWNER_PAYOUT_ADDRESS: DEFAULT_OWNER_PAYOUT_ADDRESS,
  TOKEN_SIGNING_SECRET: "unit-test-super-secret-signing-key-2026"
};

describe("non-custodial USDC payment verification & token minting", () => {
  it("verifies a valid 9 USDC Base Mainnet transfer and mints verifiable HMAC token", async () => {
    const receipt = makeUsdcReceipt(9_000_000n);
    const rpc = new JsonRpcClient(["https://mock.base.rpc"], makeMockRpcFetch(receipt));
    const now = new Date("2026-12-13T20:00:00Z");

    const record = await verifyUsdcPaymentOnChain(VALID_TX_HASH, "base", rpc, TEST_ENV, now);
    expect(record.chain).toBe("base");
    expect(record.tier).toBe("pro_30d");
    expect(record.amountUsdc).toBe(9);
    expect(record.payerAddress).toBe(PAYER);
    expect(record.recipientAddress).toBe(DEFAULT_OWNER_PAYOUT_ADDRESS);
    expect(record.confirmations).toBe(17);

    const token = await mintAccessToken(record, 5, TEST_ENV);
    expect(token.startsWith("bp_live_")).toBe(true);

    const decoded = await verifyAccessToken(token, TEST_ENV, Math.floor(now.getTime() / 1000) + 60);
    expect(decoded).not.toBeNull();
    expect(decoded?.tier).toBe("pro_30d");
    expect(decoded?.maxWebhooks).toBe(5);
    expect(decoded?.sub).toBe(PAYER);

    // Tampered token must fail verification
    const tampered = token.slice(0, -3) + "AAA";
    expect(await verifyAccessToken(tampered, TEST_ENV, Math.floor(now.getTime() / 1000) + 60)).toBeNull();

    // Expired token must fail verification
    const afterExpiry = Math.floor(new Date(record.expiresAt).getTime() / 1000) + 10;
    expect(await verifyAccessToken(token, TEST_ENV, afterExpiry)).toBeNull();
  });

  it("maps 24 USDC to team_90d and 79 USDC to lifetime tier on Polygon", async () => {
    const receipt24 = makeUsdcReceipt(24_000_000n, {
      tokenContract: SUPPORTED_CHAINS.polygon.usdcAddress
    });
    const rpc24 = new JsonRpcClient(["https://mock.polygon.rpc"], makeMockRpcFetch(receipt24));
    const rec24 = await verifyUsdcPaymentOnChain(VALID_TX_HASH, "polygon", rpc24, TEST_ENV);
    expect(rec24.tier).toBe("team_90d");

    const receipt79 = makeUsdcReceipt(79_000_000n, {
      tokenContract: SUPPORTED_CHAINS.ethereum.usdcAddress
    });
    const rpc79 = new JsonRpcClient(["https://mock.eth.rpc"], makeMockRpcFetch(receipt79));
    const rec79 = await verifyUsdcPaymentOnChain(VALID_TX_HASH, "ethereum", rpc79, TEST_ENV);
    expect(rec79.tier).toBe("lifetime");
  });

  it("rejects wrong recipient, wrong token contract, reverted tx, and insufficient USDC", async () => {
    // Wrong recipient
    const wrongRecipient = makeUsdcReceipt(9_000_000n, {
      recipient: "0x2222222222222222222222222222222222222222"
    });
    await expect(
      verifyUsdcPaymentOnChain(
        VALID_TX_HASH,
        "base",
        new JsonRpcClient(["https://mock"], makeMockRpcFetch(wrongRecipient)),
        TEST_ENV
      )
    ).rejects.toMatchObject({ code: "NO_MATCHING_USDC_TRANSFER", statusCode: 400 });

    // Wrong token contract (spoofed ERC-20)
    const spoofToken = makeUsdcReceipt(100_000_000n, {
      tokenContract: "0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef"
    });
    await expect(
      verifyUsdcPaymentOnChain(
        VALID_TX_HASH,
        "base",
        new JsonRpcClient(["https://mock"], makeMockRpcFetch(spoofToken)),
        TEST_ENV
      )
    ).rejects.toMatchObject({ code: "NO_MATCHING_USDC_TRANSFER" });

    // Reverted tx
    const failedTx = makeUsdcReceipt(9_000_000n, { status: "0x0" });
    await expect(
      verifyUsdcPaymentOnChain(
        VALID_TX_HASH,
        "base",
        new JsonRpcClient(["https://mock"], makeMockRpcFetch(failedTx)),
        TEST_ENV
      )
    ).rejects.toMatchObject({ code: "TX_FAILED" });

    // Insufficient amount (5 USDC < 9 USDC)
    const underpaid = makeUsdcReceipt(5_000_000n);
    await expect(
      verifyUsdcPaymentOnChain(
        VALID_TX_HASH,
        "base",
        new JsonRpcClient(["https://mock"], makeMockRpcFetch(underpaid)),
        TEST_ENV
      )
    ).rejects.toThrow(PaymentVerificationError);
    await expect(
      verifyUsdcPaymentOnChain(
        VALID_TX_HASH,
        "base",
        new JsonRpcClient(["https://mock"], makeMockRpcFetch(underpaid)),
        TEST_ENV
      )
    ).rejects.toMatchObject({ code: "INSUFFICIENT_AMOUNT", statusCode: 402 });
  });
});

import {
  ERC20_TRANSFER_TOPIC,
  SUPPORTED_CHAINS,
  getOwnerPayoutAddress,
  resolveTierForAmount
} from "./config.js";
import { JsonRpcClient, hexToBigInt } from "./baseRpc.js";
import type {
  AccessTokenPayload,
  Env,
  PaymentRecord,
  RpcLog,
  SupportedChain
} from "./types.js";

const TX_HASH_REGEX = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/;
const TOKEN_PREFIX = "bp_live_";

export class PaymentVerificationError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = "PaymentVerificationError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function isValidTxHash(txHash: string): boolean {
  return TX_HASH_REGEX.test(txHash.trim());
}

export function isValidAddress(addr: string): boolean {
  return ADDRESS_REGEX.test(addr.trim());
}

export function addressToTopic(address: string): string {
  const clean = address.trim().toLowerCase().replace(/^0x/, "");
  return `0x${clean.padStart(64, "0")}`;
}

export function topicToAddress(topic: string): string {
  const clean = topic.trim().toLowerCase().replace(/^0x/, "");
  return `0x${clean.slice(-40)}`;
}

export function parseUsdcTransferLogs(
  logs: RpcLog[],
  usdcContract: string,
  expectedRecipient: string
): { payerAddress: string; totalAmountBaseUnits: bigint } | null {
  const targetContract = usdcContract.toLowerCase();
  const expectedRecipientTopic = addressToTopic(expectedRecipient);

  let totalAmount = 0n;
  let payerAddress: string | null = null;

  for (const log of logs) {
    if (log.removed) continue;
    if (log.address.toLowerCase() !== targetContract) continue;
    if (!log.topics || log.topics.length < 3) continue;
    if (log.topics[0].toLowerCase() !== ERC20_TRANSFER_TOPIC) continue;
    if (log.topics[2].toLowerCase() !== expectedRecipientTopic) continue;

    const amount = hexToBigInt(log.data);
    if (amount <= 0n) continue;

    totalAmount += amount;
    if (!payerAddress) {
      payerAddress = topicToAddress(log.topics[1]);
    }
  }

  if (!payerAddress || totalAmount <= 0n) {
    return null;
  }

  return {
    payerAddress,
    totalAmountBaseUnits: totalAmount
  };
}

export async function verifyUsdcPaymentOnChain(
  txHash: string,
  chain: SupportedChain,
  rpcClient: JsonRpcClient,
  env: Env,
  now = new Date()
): Promise<PaymentRecord> {
  const normalizedHash = txHash.trim().toLowerCase();
  if (!isValidTxHash(normalizedHash)) {
    throw new PaymentVerificationError(
      "INVALID_TX_HASH",
      "Transaction hash must be a 66-character 0x-prefixed hex string.",
      400
    );
  }

  const chainConfig = SUPPORTED_CHAINS[chain];
  if (!chainConfig) {
    throw new PaymentVerificationError(
      "UNSUPPORTED_CHAIN",
      `Unsupported chain '${chain}'. Supported chains: base, polygon, ethereum.`,
      400
    );
  }

  const payoutAddress = getOwnerPayoutAddress(env);
  if (!isValidAddress(payoutAddress)) {
    throw new PaymentVerificationError(
      "SERVER_MISCONFIGURED",
      "Server payout address configuration is invalid.",
      500
    );
  }

  const [receiptRes, latestBlockRes] = await Promise.all([
    rpcClient.getTransactionReceipt(normalizedHash),
    rpcClient.getBlockNumber()
  ]);

  const receipt = receiptRes.result;
  if (!receipt) {
    throw new PaymentVerificationError(
      "TX_NOT_FOUND",
      `Transaction ${normalizedHash} was not found or is not yet mined on ${chainConfig.name}.`,
      404
    );
  }

  if (receipt.status !== "0x1") {
    throw new PaymentVerificationError(
      "TX_FAILED",
      `Transaction ${normalizedHash} reverted on-chain (status=${receipt.status}).`,
      400
    );
  }

  const txBlockNumber = Number(hexToBigInt(receipt.blockNumber));
  const latestBlock = latestBlockRes.result;
  const confirmations = Math.max(1, latestBlock - txBlockNumber + 1);

  if (confirmations < chainConfig.minConfirmations) {
    throw new PaymentVerificationError(
      "INSUFFICIENT_CONFIRMATIONS",
      `Transaction has ${confirmations} confirmation(s); ${chainConfig.minConfirmations} required on ${chainConfig.name}.`,
      409
    );
  }

  const transfer = parseUsdcTransferLogs(
    receipt.logs || [],
    chainConfig.usdcAddress,
    payoutAddress
  );

  if (!transfer) {
    throw new PaymentVerificationError(
      "NO_MATCHING_USDC_TRANSFER",
      `No ERC-20 USDC Transfer log to ${payoutAddress} on contract ${chainConfig.usdcAddress} was found in tx ${normalizedHash}.`,
      400
    );
  }

  const tier = resolveTierForAmount(transfer.totalAmountBaseUnits);
  if (!tier) {
    const paidUsdc = Number(transfer.totalAmountBaseUnits) / 10 ** chainConfig.usdcDecimals;
    throw new PaymentVerificationError(
      "INSUFFICIENT_AMOUNT",
      `Transferred ${paidUsdc.toFixed(2)} USDC, which is below the minimum 9.00 USDC Pro Pass threshold.`,
      402
    );
  }

  const amountUsdc =
    Math.round((Number(transfer.totalAmountBaseUnits) / 10 ** chainConfig.usdcDecimals) * 100) / 100;
  const expiresAt = new Date(now.getTime() + tier.durationDays * 86_400_000).toISOString();
  const receiptId = `BP-${chain.toUpperCase()}-${normalizedHash.slice(2, 10).toUpperCase()}`;

  return {
    txHash: normalizedHash,
    chain,
    payerAddress: transfer.payerAddress,
    recipientAddress: payoutAddress,
    tokenContract: chainConfig.usdcAddress,
    amountBaseUnits: transfer.totalAmountBaseUnits.toString(),
    amountUsdc,
    tier: tier.id,
    blockNumber: txBlockNumber,
    confirmations,
    verifiedAt: now.toISOString(),
    expiresAt,
    receiptId
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return new Uint8Array(sig);
}

export function getTokenSigningSecret(env: Env): string {
  if (env.TOKEN_SIGNING_SECRET && env.TOKEN_SIGNING_SECRET.trim().length >= 16) {
    return env.TOKEN_SIGNING_SECRET.trim();
  }
  // Deterministic fallback for zero-config local/dev testing; production deployments should set TOKEN_SIGNING_SECRET via wrangler secret.
  return `basepulse-dev-signing-key::${getOwnerPayoutAddress(env).toLowerCase()}`;
}

export async function mintAccessToken(
  payment: PaymentRecord,
  maxWebhooks: number,
  env: Env
): Promise<string> {
  const iat = Math.floor(new Date(payment.verifiedAt).getTime() / 1000);
  const exp = Math.floor(new Date(payment.expiresAt).getTime() / 1000);

  const payload: AccessTokenPayload = {
    sub: payment.payerAddress.toLowerCase(),
    txHash: payment.txHash,
    chain: payment.chain,
    tier: payment.tier,
    amountUsdc: payment.amountUsdc,
    maxWebhooks,
    iat,
    exp
  };

  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const encodedPayload = bytesToBase64Url(payloadBytes);
  const sigBytes = await hmacSha256(getTokenSigningSecret(env), encodedPayload);
  const encodedSig = bytesToBase64Url(sigBytes);

  return `${TOKEN_PREFIX}${encodedPayload}.${encodedSig}`;
}

export async function verifyAccessToken(
  token: string,
  env: Env,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<AccessTokenPayload | null> {
  if (!token || !token.startsWith(TOKEN_PREFIX)) return null;
  const body = token.slice(TOKEN_PREFIX.length);
  const dotIdx = body.indexOf(".");
  if (dotIdx <= 0 || dotIdx === body.length - 1) return null;

  const encodedPayload = body.slice(0, dotIdx);
  const encodedSig = body.slice(dotIdx + 1);

  try {
    const expectedSig = await hmacSha256(getTokenSigningSecret(env), encodedPayload);
    const providedSig = base64UrlToBytes(encodedSig);
    if (!constantTimeEqual(expectedSig, providedSig)) return null;

    const jsonStr = new TextDecoder().decode(base64UrlToBytes(encodedPayload));
    const parsed = JSON.parse(jsonStr) as AccessTokenPayload;
    if (!parsed.sub || !parsed.txHash || !parsed.exp || parsed.exp < nowSec) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function computeHmacHex(secret: string, body: string): Promise<string> {
  const bytes = await hmacSha256(secret, body);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

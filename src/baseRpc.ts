import type { RpcBlock, RpcFeeHistory, RpcTransactionReceipt } from "./types.js";

export type FetchLike = typeof fetch;

export interface RpcCallResult<T> {
  result: T;
  endpoint: string;
}

export class RpcError extends Error {
  readonly code?: number;
  readonly endpoint: string;

  constructor(message: string, endpoint: string, code?: number) {
    super(message);
    this.name = "RpcError";
    this.endpoint = endpoint;
    this.code = code;
  }
}

export class JsonRpcClient {
  private readonly endpoints: string[];
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private requestId = 1;

  constructor(endpoints: string[], fetchImpl: FetchLike = fetch, timeoutMs = 8000) {
    if (!endpoints.length) {
      throw new Error("JsonRpcClient requires at least one RPC endpoint");
    }
    this.endpoints = endpoints;
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async call<T>(method: string, params: unknown[] = []): Promise<RpcCallResult<T>> {
    const errors: string[] = [];
    const id = this.requestId++;

    for (const endpoint of this.endpoints) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const response = await this.fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json"
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id,
            method,
            params
          }),
          signal: controller.signal
        });

        if (!response.ok) {
          errors.push(`${endpoint}: HTTP ${response.status}`);
          continue;
        }

        const payload = (await response.json()) as {
          jsonrpc?: string;
          id?: number;
          result?: T;
          error?: { code?: number; message?: string };
        };

        if (payload.error) {
          errors.push(`${endpoint}: RPC ${payload.error.code ?? ""} ${payload.error.message ?? "Unknown error"}`);
          continue;
        }

        return {
          result: payload.result as T,
          endpoint
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${endpoint}: ${msg}`);
      } finally {
        clearTimeout(timer);
      }
    }

    throw new RpcError(
      `All RPC endpoints failed for ${method}: ${errors.join(" | ")}`,
      this.endpoints[0]
    );
  }

  async getLatestBlockWithTxs(): Promise<RpcCallResult<RpcBlock>> {
    const res = await this.call<RpcBlock | null>("eth_getBlockByNumber", ["latest", true]);
    if (!res.result) {
      throw new RpcError("Latest block returned null", res.endpoint);
    }
    return { result: res.result, endpoint: res.endpoint };
  }

  async getFeeHistory(blockCount = 10, rewardPercentiles: number[] = [50, 90]): Promise<RpcCallResult<RpcFeeHistory>> {
    const hexCount = `0x${Math.max(1, Math.min(blockCount, 100)).toString(16)}`;
    return this.call<RpcFeeHistory>("eth_feeHistory", [hexCount, "latest", rewardPercentiles]);
  }

  async getBlockNumber(): Promise<RpcCallResult<number>> {
    const res = await this.call<string>("eth_blockNumber", []);
    return {
      result: Number.parseInt(res.result, 16),
      endpoint: res.endpoint
    };
  }

  async getTransactionReceipt(txHash: string): Promise<RpcCallResult<RpcTransactionReceipt | null>> {
    return this.call<RpcTransactionReceipt | null>("eth_getTransactionReceipt", [txHash]);
  }
}

export function hexToBigInt(hex: string | undefined | null): bigint {
  if (!hex || hex === "0x") return 0n;
  return BigInt(hex);
}

export function weiToGwei(wei: bigint): number {
  const scaled = Number((wei * 10_000n) / 1_000_000_000n) / 10_000;
  return Number.isFinite(scaled) ? scaled : 0;
}

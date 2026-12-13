import type { ChainSnapshot, Env, PaymentRecord, WebhookSubscription } from "./types.js";

export interface AlertStore {
  getPayment(txHash: string): Promise<PaymentRecord | null>;
  savePayment(record: PaymentRecord): Promise<void>;
  listSubscriptions(): Promise<WebhookSubscription[]>;
  listSubscriptionsByOwner(ownerAddress: string): Promise<WebhookSubscription[]>;
  getSubscription(id: string): Promise<WebhookSubscription | null>;
  saveSubscription(sub: WebhookSubscription): Promise<void>;
  deleteSubscription(id: string, ownerAddress: string): Promise<boolean>;
  getLatestSnapshot(): Promise<ChainSnapshot | null>;
  saveLatestSnapshot(snapshot: ChainSnapshot): Promise<void>;
  getStorageMode(): "kv" | "memory";
}

const SUB_INDEX_KEY = "subscriptions:index";
const SNAPSHOT_KEY = "telemetry:latest_snapshot";

function paymentKey(txHash: string): string {
  return `payment:${txHash.toLowerCase()}`;
}

function subKey(id: string): string {
  return `subscription:${id}`;
}

export class MemoryAlertStore implements AlertStore {
  private readonly payments = new Map<string, PaymentRecord>();
  private readonly subscriptions = new Map<string, WebhookSubscription>();
  private latestSnapshot: ChainSnapshot | null = null;

  async getPayment(txHash: string): Promise<PaymentRecord | null> {
    return this.payments.get(txHash.toLowerCase()) ?? null;
  }

  async savePayment(record: PaymentRecord): Promise<void> {
    this.payments.set(record.txHash.toLowerCase(), { ...record });
  }

  async listSubscriptions(): Promise<WebhookSubscription[]> {
    return [...this.subscriptions.values()].map((s) => ({ ...s }));
  }

  async listSubscriptionsByOwner(ownerAddress: string): Promise<WebhookSubscription[]> {
    const owner = ownerAddress.toLowerCase();
    return [...this.subscriptions.values()]
      .filter((s) => s.ownerAddress.toLowerCase() === owner)
      .map((s) => ({ ...s }));
  }

  async getSubscription(id: string): Promise<WebhookSubscription | null> {
    const found = this.subscriptions.get(id);
    return found ? { ...found } : null;
  }

  async saveSubscription(sub: WebhookSubscription): Promise<void> {
    this.subscriptions.set(sub.id, { ...sub });
  }

  async deleteSubscription(id: string, ownerAddress: string): Promise<boolean> {
    const existing = this.subscriptions.get(id);
    if (!existing || existing.ownerAddress.toLowerCase() !== ownerAddress.toLowerCase()) {
      return false;
    }
    return this.subscriptions.delete(id);
  }

  async getLatestSnapshot(): Promise<ChainSnapshot | null> {
    return this.latestSnapshot;
  }

  async saveLatestSnapshot(snapshot: ChainSnapshot): Promise<void> {
    this.latestSnapshot = snapshot;
  }

  getStorageMode(): "kv" | "memory" {
    return "memory";
  }
}

export class KvAlertStore implements AlertStore {
  private readonly kv: KVNamespace;

  constructor(kv: KVNamespace) {
    this.kv = kv;
  }

  async getPayment(txHash: string): Promise<PaymentRecord | null> {
    const raw = await this.kv.get(paymentKey(txHash));
    return raw ? (JSON.parse(raw) as PaymentRecord) : null;
  }

  async savePayment(record: PaymentRecord): Promise<void> {
    await this.kv.put(paymentKey(record.txHash), JSON.stringify(record));
  }

  private async getSubIds(): Promise<string[]> {
    const raw = await this.kv.get(SUB_INDEX_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
    } catch {
      return [];
    }
  }

  async listSubscriptions(): Promise<WebhookSubscription[]> {
    const ids = await this.getSubIds();
    const results = await Promise.all(ids.map((id) => this.getSubscription(id)));
    return results.filter((s): s is WebhookSubscription => s !== null);
  }

  async listSubscriptionsByOwner(ownerAddress: string): Promise<WebhookSubscription[]> {
    const owner = ownerAddress.toLowerCase();
    const all = await this.listSubscriptions();
    return all.filter((s) => s.ownerAddress.toLowerCase() === owner);
  }

  async getSubscription(id: string): Promise<WebhookSubscription | null> {
    const raw = await this.kv.get(subKey(id));
    return raw ? (JSON.parse(raw) as WebhookSubscription) : null;
  }

  async saveSubscription(sub: WebhookSubscription): Promise<void> {
    await this.kv.put(subKey(sub.id), JSON.stringify(sub));
    const ids = await this.getSubIds();
    if (!ids.includes(sub.id)) {
      ids.push(sub.id);
      await this.kv.put(SUB_INDEX_KEY, JSON.stringify(ids));
    }
  }

  async deleteSubscription(id: string, ownerAddress: string): Promise<boolean> {
    const existing = await this.getSubscription(id);
    if (!existing || existing.ownerAddress.toLowerCase() !== ownerAddress.toLowerCase()) {
      return false;
    }
    await this.kv.delete(subKey(id));
    const ids = (await this.getSubIds()).filter((entry) => entry !== id);
    await this.kv.put(SUB_INDEX_KEY, JSON.stringify(ids));
    return true;
  }

  async getLatestSnapshot(): Promise<ChainSnapshot | null> {
    const raw = await this.kv.get(SNAPSHOT_KEY);
    return raw ? (JSON.parse(raw) as ChainSnapshot) : null;
  }

  async saveLatestSnapshot(snapshot: ChainSnapshot): Promise<void> {
    await this.kv.put(SNAPSHOT_KEY, JSON.stringify(snapshot), { expirationTtl: 3600 });
  }

  getStorageMode(): "kv" | "memory" {
    return "kv";
  }
}

const fallbackMemoryStore = new MemoryAlertStore();

export function getStore(env: Env, override?: AlertStore): AlertStore {
  if (override) return override;
  if (env.ALERTS_KV) return new KvAlertStore(env.ALERTS_KV);
  return fallbackMemoryStore;
}

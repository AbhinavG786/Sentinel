import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import type { SentinelLog } from "./types";

const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 5_000;
const MAX_RETRY_DELAY_MS = 60_000;

function retryAfterMs(header: string | null): number {
  if (!header) return 0;
  const value = header.trim();
  if (/^\d+$/.test(value)) return Number(value) * 1_000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? 0 : Math.max(0, date - Date.now());
}

export class LogBatcher {
  private readonly buffer: SentinelLog[] = [];
  private readonly timer: NodeJS.Timeout;
  private readonly maxBatchSize: number;
  private inFlight = 0;
  private flushing: Promise<void> | undefined;
  private closing: Promise<void> | undefined;

  constructor(
    private readonly endpoint: string,
    private readonly apiKey: string,
    { batchInterval = 5_000, maxBatchSize = 10 }: { batchInterval?: number; maxBatchSize?: number } = {}
  ) {
    if (!Number.isSafeInteger(maxBatchSize) || maxBatchSize < 1) {
      throw new Error("Sentinel: maxBatchSize must be a positive integer");
    }
    if (!Number.isInteger(batchInterval) || batchInterval < 1 || batchInterval > 2_147_483_647) {
      throw new Error("Sentinel: batchInterval must be a positive timer interval in milliseconds");
    }
    this.maxBatchSize = maxBatchSize;
    this.timer = setInterval(() => this.flushInBackground(), batchInterval);
    this.timer.unref();
  }

  add(log: SentinelLog): void {
    if (this.closing) return;
    this.buffer.push(log);
    if (this.buffer.length >= this.maxBatchSize) this.flushInBackground();
  }

  flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (this.buffer.length === 0) return Promise.resolve();

    this.flushing = Promise.resolve().then(() => this.drain());
    return this.flushing;
  }

  close(): Promise<void> {
    if (this.closing) return this.closing;
    clearInterval(this.timer);
    this.closing = this.flush();
    return this.closing;
  }

  get pending(): number {
    return this.buffer.length + this.inFlight;
  }

  private flushInBackground(): void {
    if (this.flushing) return;
    void this.flush().catch((error: Error) => {
      console.error("[Sentinel SDK]", error.message);
    });
  }

  private async drain(): Promise<void> {
    let failed = 0;
    let firstError: Error | undefined;

    try {
      while (this.buffer.length) {
        const batch = this.buffer.splice(0, this.maxBatchSize);
        this.inFlight = batch.length;
        const results = await Promise.allSettled(batch.map((log) => this.sendLog(log)));
        this.inFlight = 0;

        for (const result of results) {
          if (result.status === "rejected") {
            failed++;
            firstError ??= result.reason;
          }
        }
      }
    } finally {
      this.inFlight = 0;
      this.flushing = undefined;
    }

    if (firstError) {
      throw new Error(`Sentinel could not deliver ${failed} log(s): ${firstError.message}`);
    }
  }

  private async sendLog(log: SentinelLog): Promise<void> {
    const deliveryId = randomUUID();
    let body: string;
    try {
      body = JSON.stringify({ logs: log });
    } catch {
      throw new Error("log could not be serialized as JSON");
    }

    for (let attempt = 1; ; attempt++) {
      const backoff = 500 * 2 ** (attempt - 1);
      const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      let response: Response;
      try {
        response = await fetch(`${this.endpoint}/firewall/api/ingest`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-API-Key": this.apiKey,
            "Idempotency-Key": deliveryId,
          },
          body,
          signal,
        });
      } catch {
        if (attempt === MAX_ATTEMPTS) {
          throw new Error(signal.aborted ? "ingest request timed out" : "could not reach the ingest endpoint");
        }
        await delay(backoff);
        continue;
      }

      void response.body?.cancel().catch(() => {});
      if (response.ok) return;

      const transient = response.status === 408 || response.status === 429 || response.status >= 500;
      const wait = Math.max(backoff, retryAfterMs(response.headers.get("Retry-After")));
      if (!transient || attempt === MAX_ATTEMPTS || wait > MAX_RETRY_DELAY_MS) {
        throw new Error(`ingest returned HTTP ${response.status}`);
      }
      await delay(wait);
    }
  }
}

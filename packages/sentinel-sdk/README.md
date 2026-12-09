# @sentinel/sdk

Lightweight SDK to send production error logs to the **Sentinel** AI-powered observability platform. Zero runtime dependencies — uses native `fetch`.

## Installation

```bash
npm install @sentinel/sdk
```

## Quick Start

```typescript
import { Sentinel } from "@sentinel/sdk";

const sentinel = new Sentinel({
  endpoint: "https://your-sentinel-host.com",
  apiKey: "your-project-api-key",
  source: "payment-service",
});

// Capture an error manually
try {
  await chargeUser(userId, amount);
} catch (error) {
  sentinel.captureException(error, { severity: "critical" });
}

// Capture a custom message
sentinel.captureMessage("User checkout started", {
  severity: "low",
  metadata: { userId, cartTotal },
});
```

## Auto-Capture

Automatically capture all uncaught exceptions and unhandled promise rejections:

```typescript
sentinel.enableAutoCapture();
// That's it — crashes are now reported to Sentinel
```

## Express Middleware

Drop-in Express error handler that captures errors with request context:

```typescript
import express from "express";
import { Sentinel } from "@sentinel/sdk";

const app = express();
const sentinel = new Sentinel({
  endpoint: "https://sentinel.yourcompany.com",
  apiKey: "sk-your-key",
  source: "api-server",
});

// Your routes...
app.get("/api/data", (req, res) => { /* ... */ });

// Add Sentinel error handler LAST (after all routes)
app.use(sentinel.expressErrorHandler());

// Graceful shutdown
process.on("SIGTERM", async () => {
  try {
    await sentinel.close();
    process.exit(0);
  } catch (error) {
    console.error("Sentinel delivery failed during shutdown", error);
    process.exit(1);
  }
});
```

The middleware automatically captures:
- Error name, message, and stack trace
- HTTP method, URL, IP, and User-Agent
- `X-Trace-Id` header (if present) for distributed tracing

## Configuration

```typescript
const sentinel = new Sentinel({
  endpoint: "https://sentinel.yourcompany.com",  // Required
  apiKey: "sk-your-key",                          // Required
  source: "my-service",                           // Required
  batchInterval: 5000,     // Flush every 5s (default)
  maxBatchSize: 10,        // Flush after 10 logs (default)
  defaultSeverity: "high", // Default severity for captureException (default)
});
```

## API Reference

### `sentinel.captureException(error, meta?)`
Captures an `Error` object with optional severity, traceId, and metadata.

### `sentinel.captureMessage(message, meta?)`
Captures a custom log message.

### `sentinel.enableAutoCapture()`
Hooks into `process.on('uncaughtException')` and `process.on('unhandledRejection')`.

### `sentinel.expressErrorHandler()`
Returns an Express error-handling middleware `(err, req, res, next)`.

### `sentinel.flush()`
Starts sending queued logs or joins the current send. The promise rejects if delivery fails for any log in that flush.

### `sentinel.close()`
Stops accepting logs, removes the SDK's auto-capture listeners, and waits for queued and in-flight sends. The promise rejects if delivery fails in that final flush. Call during graceful shutdown.

### `sentinel.pendingLogs`
Number of queued logs plus logs in the current send batch.

## Delivery and retries

Each request times out after five seconds. Network errors and HTTP `408`, `429`, and `5xx` responses get up to three attempts total. The SDK respects `Retry-After` values up to 60 seconds and treats longer waits as delivery failures. Other HTTP errors, including invalid project keys, fail on the first attempt. Automatic flushes report failures through the console, and failed logs leave the queue after their last attempt.

The SDK uses a stable delivery ID for each captured log. A current Sentinel gateway with the ingest-receipts migration applied reuses the accepted result if a response is lost. Separate log calls get separate delivery IDs even when they share a trace ID.

## How It Works

1. **Capture** — `captureException` / `captureMessage` / auto-capture collects the error
2. **Buffer** — Logs are batched in memory (configurable interval + max size)
3. **Send** — Batched logs are POSTed to `POST /firewall/api/ingest` with `X-API-Key` auth
4. **Sanitize** — Sentinel's firewall strips sensitive data (emails, IPs, tokens, API keys)
5. **Analyze** — Gemini AI analyzes the sanitized log and returns root cause + resolution
6. **Dashboard** — View incidents, AI analysis, and alerts on the Sentinel dashboard

## License

ISC

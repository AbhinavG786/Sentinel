# @abhinavg786/sentinel-sdk

Send application logs and errors to a [Sentinel](https://github.com/AbhinavG786/Sentinel) gateway. The SDK runs on Node.js 22 or newer and uses native `fetch` with zero runtime dependencies.

## Installation

```bash
npm install @abhinavg786/sentinel-sdk
```

## Connect to Sentinel

For a self-hosted setup, follow the [backend setup](https://github.com/AbhinavG786/Sentinel#local-stack) to start the gateway, services, and database. Then follow the [separate Sentinel dashboard setup](https://github.com/AbhinavG786/Sentinel-Frontend#local-development). If your team provides a Sentinel deployment, get the dashboard and gateway URLs from its operator.

In the dashboard, open **Settings → API Keys**, create a project, and copy its key. Set `SENTINEL_ENDPOINT` to the gateway URL, such as `http://localhost:3000` for local development, and set `SENTINEL_API_KEY` in the application server's environment. Use the same gateway URL for the SDK and dashboard, and use HTTPS for remote deployments.

Slack and Resend delivery are optional backend integrations. SDK ingestion and in-dashboard alerts work with those credentials unset.

The Sentinel backend selects the analysis provider. Gemini is the default. Self-hosted deployments can opt into [LiteLLM with local Ollama](https://github.com/AbhinavG786/Sentinel#local-analysis-with-litellm-and-ollama). Keep provider credentials in the backend and use the same SDK gateway URL and project key.

```typescript
import { Sentinel } from "@abhinavg786/sentinel-sdk";

const endpoint = process.env.SENTINEL_ENDPOINT;
const apiKey = process.env.SENTINEL_API_KEY;
if (!endpoint || !apiKey) {
  throw new Error("Set SENTINEL_ENDPOINT and SENTINEL_API_KEY");
}

const sentinel = new Sentinel({
  endpoint,
  apiKey,
  source: "payment-service",
});

sentinel.captureMessage("Synthetic Sentinel connection check", { severity: "low" });
await sentinel.close();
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
import { Sentinel } from "@abhinavg786/sentinel-sdk";

const app = express();
const sentinel = new Sentinel({
  endpoint: "https://sentinel.yourcompany.com",
  apiKey: process.env.SENTINEL_API_KEY ?? "",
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

1. Capture logs with `captureException`, `captureMessage`, or auto-capture.
2. The SDK queues logs in memory and sends each log to `POST /firewall/api/ingest` with the project key.
3. The gateway forwards the log to the firewall. The firewall applies redaction rules before sending incident text to the configured analysis provider.
4. Open the dashboard to see incidents, their sanitized logs, analysis, and alerts.

## License

ISC

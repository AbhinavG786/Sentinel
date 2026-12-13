# Sentinel — Backend

AI-powered observability and prompt firewall for production logs.

This repository contains the backend services for Sentinel: an event-driven platform that
ingests production logs, sanitizes sensitive data with a prompt firewall, analyzes the
sanitized logs with Gemini or a configured LiteLLM gateway, and routes events through Kafka for storage,
audit, and notifications.

## Start here

| Component | What it does | Where to start |
| --- | --- | --- |
| Backend | Runs the API gateway, firewall, services, and infrastructure. | [Local backend setup](#local-stack) |
| Web dashboard | Shows incidents, redaction, analysis, alerts, and project API keys. | [Sentinel-Frontend repository and setup](https://github.com/AbhinavG786/Sentinel-Frontend#local-development) |
| Node.js SDK | Sends application logs to a Sentinel gateway. | [npm package](https://www.npmjs.com/package/@abhinavg786/sentinel-sdk) and [SDK setup](packages/sentinel-sdk#connect-to-sentinel) |

To self-host Sentinel, start the backend first, then run or deploy the dashboard from its own repository. Configure the dashboard and SDK with the same gateway URL. If your team already provides a Sentinel deployment, ask for its dashboard URL, gateway URL, and a project key.

---

## Quick overview

- Ingest: `POST /firewall/api/ingest` — accepts raw logs or SDK calls.
- Sanitization: regex + knowledge-policy DB removes emails, IPs, API keys, tokens.
- AI analysis: The firewall calls Gemini by default and supports an optional LiteLLM gateway. Both return `{summary, root_cause, resolution, confidence}`.
- Event bus: Kafka topics carry traceId through the entire pipeline.

## Architecture (high level)

- API Gateway (port 3000): auth, rate-limiting, Redis cache, proxies to services.
- Services:
  - User Service (:4000) — user auth/CRUD
  - Incident Service (:4001) — dedupe, store incidents, update AI summaries
  - Firewall Service (:4002) — ingest, sanitize, produce `incident.created` and `policy.violation`
  - Audit Service (:4003) — consume audit events and policy logs
  - Notification Service (:4004) — Slack / Email notifications
- Infrastructure: Kafka (+Zookeeper), PostgreSQL, Redis

Trace IDs are generated early and propagated on every Kafka event.

## Kafka topics (selected)

- `incident.created` — produced by Firewall; consumed by Incident Service
- `incident.stored` — produced by Incident Service; consumed by Firewall AI
- `incident.analyzed` — produced after AI analysis; consumed by Incident Service
- `audit.event`, `alert.created`, `policy.violation` — audit/alerting flows

## Local stack

Run these commands from the backend repository with Node.js 22 and Docker Compose.

1. Copy `.env.example` to `.env`. Use the Compose service names for URLs inside Docker.

   ```dotenv
   DATABASE_URL=postgresql://postgres:postgres@postgres:5432/postgres
   KAFKA_BROKER=kafka:9092
   REDIS_URL=redis://redis:6379
   USER_SERVICE_URL=http://user-service:4000
   INCIDENT_SERVICE_URL=http://incident-service:4001
   FIREWALL_SERVICE_URL=http://firewall-service:4002
   AUDIT_SERVICE_URL=http://audit-service:4003
   NOTIFICATION_SERVICE_URL=http://notification-service:4004
   ```

   Set `JWT_SECRET` to a strong random value shared by the services. Set `GOOGLE_GENAI_API_KEY` for Gemini analysis. The default model is `gemini-3.5-flash-lite`. Set `GOOGLE_GENAI_MODEL` to use another Gemini model that supports structured output. For optional Slack delivery set `SLACK_WEBHOOK_URL`. For optional email delivery set `RESEND_API_KEY`, `EMAIL_FROM`, and `EMAIL_TO`.

2. Install dependencies, compile shared utilities, and start PostgreSQL.

   ```powershell
   npm ci
   npm run build --workspace=@shared/utils
   docker compose up -d --wait postgres
   ```

3. Apply migrations from the host using PostgreSQL's published port, then start the stack.

   ```powershell
   $env:DATABASE_URL = 'postgresql://postgres:postgres@localhost:5433/postgres'
   npm run migrate:latest
   Remove-Item Env:DATABASE_URL
   docker compose up --build
   ```

4. In another terminal, clone [Sentinel-Frontend](https://github.com/AbhinavG786/Sentinel-Frontend) and start the dashboard on port 3001. The gateway serves REST and Socket.IO on port 3000.

   ```powershell
   git clone https://github.com/AbhinavG786/Sentinel-Frontend.git
   Set-Location Sentinel-Frontend
   npm ci
   npm run dev
   ```

## Local analysis with LiteLLM and Ollama

The optional Compose overlay runs LiteLLM and CPU-based Ollama in Docker Desktop on Windows. Ollama stays on the Compose network and its model files live in a named volume. LiteLLM exposes a loopback endpoint on port 4100 for the smoke test. The overlay selects a local Ollama model and keeps cloud inference disabled in Ollama.

Start the [local stack](#local-stack) first. From the backend folder, run these PowerShell commands in the same terminal:

```powershell
# Clear any host-side DATABASE_URL left over from running migrations.
Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
$env:LITELLM_API_KEY = 'sk-' + (node -p "require('node:crypto').randomBytes(24).toString('hex')")
$localStack = @('-f', 'docker-compose.yml', '-f', 'docker-compose.ollama.yml')

docker compose @localStack up -d ollama litellm
docker compose @localStack exec -T ollama ollama pull qwen2.5:1.5b
```

Test the model alias through LiteLLM before switching the firewall. This first call also warms up the model.

```powershell
$request = @{
    model = 'sentinel-local'
    messages = @(@{ role = 'user'; content = 'Reply briefly to this synthetic test.' })
    stream = $false
} | ConvertTo-Json -Depth 5
$response = Invoke-RestMethod -Uri 'http://127.0.0.1:4100/v1/chat/completions' -Method Post `
    -Headers @{ Authorization = "Bearer $env:LITELLM_API_KEY" } -ContentType 'application/json' -Body $request -TimeoutSec 180
$response.choices[0].message.content

docker compose @localStack up -d --build --no-deps firewall-service
```

Run the SDK smoke test with an existing Sentinel project key. Use the usual Sentinel gateway on port 3000. In the dashboard, find the trace ID and check the sanitized log and AI analysis. The Ollama overlay allows 180 seconds for cold model starts and CPU inference. Set `LITELLM_TIMEOUT_MS` to override this deadline (1,000–240,000 ms). Standalone LiteLLM defaults to 90 seconds. On a timeout the incident stays stored and the analysis is not retried automatically. If analysis is still pending, check `docker compose @localStack logs --tail 50 firewall-service litellm ollama`.

If ingest returns HTTP 500 and the firewall logs `ECONNREFUSED` on port `5433`, clear the PowerShell `DATABASE_URL` override as shown above and rerun the firewall startup command. The backend `.env` uses `postgres:5432` for connections between containers. `localhost:5433` is for commands run directly on Windows.

The model defaults to `qwen2.5:1.5b` for a small local smoke test. Set `OLLAMA_MODEL` before starting the overlay and pull the matching model to try another model. See [Ollama Docker](https://docs.ollama.com/docker) and [LiteLLM's Ollama setup](https://docs.litellm.ai/docs/providers/ollama).

To use an existing LiteLLM deployment instead of the overlay, set `AI_PROVIDER=litellm`, `LITELLM_BASE_URL` to its reachable base URL including `/v1`, `LITELLM_MODEL` to a configured model alias, and `LITELLM_API_KEY` if the proxy requires authentication. Apply the base Compose file to recreate the firewall. To switch back, set `AI_PROVIDER=gemini` and recreate the firewall with `docker compose up -d --build --no-deps firewall-service`.

## Ingest a log

Register or sign in to the dashboard and create a project under **Settings → API Keys**. From a server-side integration, send its key in the `X-API-Key` header.

```bash
curl -X POST http://localhost:3000/firewall/api/ingest \
  -H "Content-Type: application/json" \
  -H "X-API-Key: ${SENTINEL_API_KEY}" \
  -d '{"logs":{"source":"payment-service","severity":"high","message":"Connection refused at 192.0.2.20","traceId":"request-42"}}'
```

The endpoint acknowledges queueing. The dashboard shows the incident after storage and the analysis after the configured provider responds. For the Node SDK, see [packages/sentinel-sdk](packages/sentinel-sdk).

The SDK sends a UUID in `Idempotency-Key` and reuses it across retries of the same log. Direct HTTP clients can use this header too. The gateway returns HTTP 200 for a matching replay, HTTP 409 for a different payload using the same key within a project, and HTTP 400 for a malformed key. Use a new key for each new log even when the logs share a trace ID.

## Developer notes & important files

- Shared utilities: [packages/shared-utils](packages/shared-utils)
- SDK (client): [packages/sentinel-sdk](packages/sentinel-sdk)
- Gateway: `src/gateway` — proxy routes and middleware
- Services: `src/services/*` — each microservice has its own package.json and tsconfig
- Knex root config: `knexfile.root.ts`
- Migrations: `packages/shared-utils/src/db/migrations` (see repo tree)

---

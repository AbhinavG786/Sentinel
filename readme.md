# Sentinel — Backend

AI-powered observability and prompt firewall for production logs.

This repository contains the backend services for Sentinel: an event-driven platform that
ingests production logs, sanitizes sensitive data with a prompt firewall, uses an LLM
(Gemini) for analysis, and routes events through Kafka to microservices for storage,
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
- AI analysis: Firewall calls Gemini to produce `{summary, root_cause, resolution, confidence}`.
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

## Ingest a log

Register or sign in to the dashboard and create a project under **Settings → API Keys**. From a server-side integration, send its key in the `X-API-Key` header.

```bash
curl -X POST http://localhost:3000/firewall/api/ingest \
  -H "Content-Type: application/json" \
  -H "X-API-Key: ${SENTINEL_API_KEY}" \
  -d '{"logs":{"source":"payment-service","severity":"high","message":"Connection refused at 192.0.2.20","traceId":"request-42"}}'
```

The endpoint acknowledges queueing. The dashboard shows the incident after storage and the analysis after Gemini responds. For the Node SDK, see [packages/sentinel-sdk](packages/sentinel-sdk).

The SDK sends a UUID in `Idempotency-Key` and reuses it across retries of the same log. Direct HTTP clients can use this header too. The gateway returns HTTP 200 for a matching replay, HTTP 409 for a different payload using the same key within a project, and HTTP 400 for a malformed key. Use a new key for each new log even when the logs share a trace ID.

## Developer notes & important files

- Shared utilities: [packages/shared-utils](packages/shared-utils)
- SDK (client): [packages/sentinel-sdk](packages/sentinel-sdk)
- Gateway: `src/gateway` — proxy routes and middleware
- Services: `src/services/*` — each microservice has its own package.json and tsconfig
- Knex root config: `knexfile.root.ts`
- Migrations: `packages/shared-utils/src/db/migrations` (see repo tree)

---

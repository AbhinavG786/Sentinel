const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");
const { analyzeIncident, getLiteLLMTimeoutMs } = require("../dist/ai/analyzer.js");

const result = {
  summary: "A database connection failed.",
  root_cause: "Database unavailable.",
  resolution: "Check the database listener.",
  confidence: 0.8,
};

beforeEach(() => {
  for (const key of ["AI_PROVIDER", "GOOGLE_GENAI_API_KEY", "GOOGLE_GENAI_MODEL", "GOOGLE_GENAI_USE_VERTEXAI", "LITELLM_BASE_URL", "LITELLM_MODEL", "LITELLM_API_KEY", "LITELLM_TIMEOUT_MS"]) {
    delete process.env[key];
  }
});

function configureLiteLLM() {
  process.env.AI_PROVIDER = "litellm";
  process.env.LITELLM_BASE_URL = "http://litellm.example/v1/";
  process.env.LITELLM_MODEL = "sentinel-local";
}

test("defaults to Gemini without LiteLLM configuration", async (t) => {
  process.env.GOOGLE_GENAI_API_KEY = "fixture-key";
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.match(String(url), /generativelanguage\.googleapis\.com\/.*gemini-3\.5-flash-lite:generateContent/);
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }] });
  });
  assert.deepEqual(await analyzeIncident("fixture"), result);
});

test("uses the LiteLLM alias, sanitized input, schema and optional key", async (t) => {
  configureLiteLLM();
  process.env.LITELLM_API_KEY = "fixture-key";
  const fetchMock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.href, "http://litellm.example/v1/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer fixture-key");
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    const body = JSON.parse(options.body);
    assert.equal(body.model, "sentinel-local");
    assert.equal(body.stream, false);
    assert.equal(body.messages[1].content, "Error at [REDACTED_IP]");
    assert.deepEqual(body.response_format.json_schema.schema.required, Object.keys(result));
    return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });
  });
  assert.deepEqual(await analyzeIncident("Error at [REDACTED_IP]"), result);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("rejects invalid model output", async (t) => {
  configureLiteLLM();
  t.mock.method(globalThis, "fetch", async () => Response.json({
    choices: [{ message: { content: JSON.stringify({ ...result, confidence: 2 }) } }],
  }));
  await assert.rejects(analyzeIncident("fixture"), /invalid incident analysis/);
});

test("reports LiteLLM failures without response content or fallback", async (t) => {
  configureLiteLLM();
  process.env.GOOGLE_GENAI_API_KEY = "unused-fixture-key";
  const fetchMock = t.mock.method(globalThis, "fetch", async () => new Response("private fixture body", { status: 503 }));
  await assert.rejects(analyzeIncident("fixture"), { message: "LiteLLM returned HTTP 503" });
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("reports a LiteLLM timeout without fallback", async (t) => {
  configureLiteLLM();
  assert.equal(getLiteLLMTimeoutMs(), 90_000);
  process.env.LITELLM_TIMEOUT_MS = "180000";
  t.mock.method(AbortSignal, "timeout", (ms) => {
    assert.equal(ms, 180_000);
    return AbortSignal.abort();
  });
  t.mock.method(globalThis, "fetch", async (_url, { signal }) => signal.throwIfAborted());
  await assert.rejects(analyzeIncident("fixture"), { message: "LiteLLM analysis timed out" });
});

test("rejects LiteLLM timeouts outside the supported range", () => {
  for (const value of ["0", "240001", "3.5", "no timeout"]) {
    process.env.LITELLM_TIMEOUT_MS = value;
    assert.throws(getLiteLLMTimeoutMs, /LITELLM_TIMEOUT_MS/);
  }
});

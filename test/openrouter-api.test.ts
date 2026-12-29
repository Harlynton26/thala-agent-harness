import test from "node:test";
import assert from "node:assert/strict";
import {
  OpenRouterAdapter,
  OPENROUTER_FREE_MODEL,
  OPENROUTER_FREE_ENDPOINT,
  validateOpenRouterFreeQuote,
  confirmOpenRouterFreeQuote,
  AgentExecutionError,
} from "../src/index.js";
import type { ModelRequest, HttpTransport } from "../src/index.js";
import { fixtureResponse, offline } from "./fixtures/http-fixtures.js";
import { freeQuote, routerResponse } from "./fixtures/openrouter-fixtures.js";
const request: ModelRequest = {
  model: OPENROUTER_FREE_MODEL,
  instruction: "Return a JSON proposal; no tools.",
  input: "Create answer.mjs",
  handoff: undefined,
};
const options = () => ({ freeQuote: freeQuote(), generation: { maxOutputTokens: 32 } });
const executionStatus = (status: string) => (error: unknown) =>
  error instanceof AgentExecutionError && error.execution.status === status;

test("fixed free JSON proposal: zero price ceilings, endpoint pin, no tools/plugins/fallbacks and provider cost evidence", async () => {
  let count = 0;
  const adapter = new OpenRouterAdapter({
    ...options(),
    transport: {
      mode: "offline",
      async send(value) {
        count++;
        assert.equal(value.url, "https://openrouter.ai/api/v1/chat/completions");
        assert.equal(value.headers.authorization, undefined);
        const body = JSON.parse(value.body);
        assert.equal(body.model, OPENROUTER_FREE_MODEL);
        assert.deepEqual(body.provider, {
          only: [OPENROUTER_FREE_ENDPOINT],
          order: [OPENROUTER_FREE_ENDPOINT],
          allow_fallbacks: false,
          require_parameters: true,
          max_price: { prompt: 0, completion: 0, request: 0, image: 0 },
        });
        assert.deepEqual(body.tools, []);
        assert.equal(body.tool_choice, "none");
        assert.deepEqual(body.plugins, []);
        assert.equal(body.models, undefined);
        assert.equal(body.stream, false);
        assert.equal(body.max_tokens, 32);
        assert.equal(body.response_format.type, "json_object");
        return fixtureResponse(routerResponse());
      },
    },
  });
  const result = await adapter.generate(request);
  assert.equal(count, 1);
  assert.equal(result.execution?.kind, "http");
  assert.equal(result.execution?.kind === "http" && result.execution.costUsd, 0);
  assert.deepEqual(result.usage, {
    inputTokens: 10,
    outputTokens: 12,
    totalTokens: 22,
    reasoningTokens: 2,
  });
  assert.equal(JSON.parse(result.text).files[0].path, "answer.mjs");
});
for (const price of ["0.01", "-1", "1e-999", "NaN", null, undefined])
  test(`rejects unconfirmed fee ${String(price)} before any request`, () => {
    assert.throws(
      () =>
        new OpenRouterAdapter({
          ...options(),
          freeQuote: {
            ...freeQuote(),
            pricing: { prompt: price, completion: "0" },
          } as unknown as ReturnType<typeof freeQuote>,
        }),
    );
  });
test("missing, stale/future, extra-cost, unknown model/endpoint and unsupported parameter quotes fail closed", () => {
  for (const quote of [
    undefined,
    { ...freeQuote(), checkedAt: "bad" },
    { ...freeQuote(), checkedAt: new Date(Date.now() - 3600001).toISOString() },
    { ...freeQuote(), checkedAt: new Date(Date.now() + 60000).toISOString() },
    { ...freeQuote(), model: "particle-ai/particle-1" },
    { ...freeQuote(), endpoint: "other" },
    { ...freeQuote(), endpointPricing: { prompt: "0", completion: "0", request: "0.01" } },
    { ...freeQuote(), supportedParameters: ["max_tokens"] },
  ])
    assert.throws(() => validateOpenRouterFreeQuote(quote));
});
test("public catalog confirmation requires active endpoint, all-zero fees and explicit none tool support", () => {
  const q = freeQuote();
  const catalog = {
    data: [
      {
        id: q.model,
        pricing: q.pricing,
        architecture: { input_modalities: ["text"], output_modalities: ["text"] },
      },
    ],
  };
  const endpoint = {
    data: {
      id: q.model,
      endpoints: [
        {
          tag: q.endpoint,
          model_id: q.model,
          status: 0,
          pricing: q.endpointPricing,
          supports_tool_choice: { none: true },
          supported_parameters: q.supportedParameters,
        },
      ],
    },
  };
  assert.equal(confirmOpenRouterFreeQuote(catalog, endpoint).model, q.model);
  assert.throws(() =>
    confirmOpenRouterFreeQuote(catalog, {
      data: { ...endpoint.data, endpoints: [{ ...endpoint.data.endpoints[0], status: 1 }] },
    }),
  );
  assert.throws(() =>
    confirmOpenRouterFreeQuote(catalog, {
      data: {
        ...endpoint.data,
        endpoints: [{ ...endpoint.data.endpoints[0], supports_tool_choice: { none: false } }],
      },
    }),
  );
});
test("no authorization or separate OpenRouter credentials cannot dispatch; OpenAI key is never a fallback", async (t) => {
  const savedRouter = process.env.OPENROUTER_API_KEY,
    savedAI = process.env.OPENAI_API_KEY;
  t.after(() => {
    for (const [key, value] of Object.entries({
      OPENROUTER_API_KEY: savedRouter,
      OPENAI_API_KEY: savedAI,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  delete process.env.OPENROUTER_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-openai-only";
  let count = 0;
  const transport: HttpTransport = {
    mode: "live",
    async send(value) {
      count++;
      assert.equal(value.headers.authorization, "Bearer synthetic-router-only");
      return fixtureResponse(routerResponse());
    },
  };
  await assert.rejects(
    new OpenRouterAdapter({ ...options(), transport }).generate(request),
    executionStatus("not_authorized"),
  );
  assert.equal(count, 0);
  await assert.rejects(
    new OpenRouterAdapter({ ...options(), transport, allowLiveRequests: true }).generate(request),
    executionStatus("missing_credentials"),
  );
  assert.equal(count, 0);
  process.env.OPENROUTER_API_KEY = "synthetic-router-only";
  await new OpenRouterAdapter({ ...options(), transport, allowLiveRequests: true }).generate(
    request,
  );
  assert.equal(count, 1);
});
test("paid and router model selection is rejected without transport or fallback", async () => {
  let sends = 0;
  const adapter = new OpenRouterAdapter({
    ...options(),
    transport: {
      mode: "offline",
      async send() {
        sends++;
        return fixtureResponse(routerResponse());
      },
    },
  });
  for (const model of [
    "particle-ai/particle-1",
    "openrouter/free",
    "openrouter/auto",
    "other/model:free",
  ])
    await assert.rejects(adapter.generate({ ...request, model }));
  assert.equal(sends, 0);
});
for (const [name, payload] of Object.entries({
  "nonzero-cost": { ...routerResponse(), usage: { ...routerResponse().usage, cost: 0.01 } },
  "missing-cost": { ...routerResponse(), usage: { prompt_tokens: 10 } },
  "charged-upstream": {
    ...routerResponse(),
    usage: { ...routerResponse().usage, cost_details: { upstream_inference_cost: 0.2 } },
  },
  tools: {
    ...routerResponse(),
    choices: [
      {
        finish_reason: "tool_calls",
        message: { role: "assistant", content: "{}", tool_calls: [{ name: "shell" }] },
      },
    ],
  },
  length: {
    ...routerResponse(),
    choices: [{ ...routerResponse().choices[0], finish_reason: "length" }],
  },
  "malformed-json": routerResponse("NOT_JSON"),
  empty: routerResponse(""),
  "substituted-model": { ...routerResponse(), model: "other/model" },
  "array-json": routerResponse("[]"),
  "invalid-usage": {
    ...routerResponse(),
    usage: { ...routerResponse().usage, completion_tokens: -1 },
  },
  "unexpected-response": { object: "response", output: [] },
}))
  test(`rejects ${name} with a single attempt`, async () => {
    let calls = 0;
    const adapter = new OpenRouterAdapter({
      ...options(),
      transport: {
        mode: "offline",
        async send() {
          calls++;
          return fixtureResponse(payload);
        },
      },
    });
    await assert.rejects(adapter.generate(request));
    assert.equal(calls, 1);
  });
test("positive provider cost remains visible on a rejected response, not silently normalized to zero", async () => {
  await assert.rejects(
    new OpenRouterAdapter({
      ...options(),
      transport: offline({ ...routerResponse(), usage: { ...routerResponse().usage, cost: 0.1 } }),
    }).generate(request),
    (error) =>
      error instanceof AgentExecutionError &&
      error.execution.kind === "http" &&
      error.execution.costUsd === 0.1,
  );
});
for (const status of [401, 403, 429, 500])
  test(`HTTP ${status} never retries`, async () => {
    let calls = 0;
    await assert.rejects(
      new OpenRouterAdapter({
        ...options(),
        transport: {
          mode: "offline",
          async send() {
            calls++;
            return fixtureResponse({ error: { message: "untrusted secret" } }, { status });
          },
        },
      }).generate(request),
    );
    assert.equal(calls, 1);
  });
test("bounded output, cancellation, deadline and late responses remain fail closed", async () => {
  await assert.rejects(
    new OpenRouterAdapter({
      ...options(),
      maxResponseBytes: 64,
      transport: offline(routerResponse()),
    }).generate(request),
    executionStatus("response_limit"),
  );
  const stopped = new AbortController();
  stopped.abort();
  let calls = 0;
  await assert.rejects(
    new OpenRouterAdapter({
      ...options(),
      transport: {
        mode: "offline",
        async send() {
          calls++;
          return fixtureResponse(routerResponse());
        },
      },
    }).generate({ ...request, signal: stopped.signal }),
    executionStatus("cancelled"),
  );
  assert.equal(calls, 0);
  let cleaned = 0;
  const adapter = new OpenRouterAdapter({
    ...options(),
    timeoutMs: 10,
    transport: {
      mode: "offline",
      async send() {
        await new Promise((resolve) => setTimeout(resolve, 35));
        return fixtureResponse(routerResponse(), {
          onCancel() {
            cleaned++;
          },
        });
      },
    },
  });
  await assert.rejects(adapter.generate(request), executionStatus("timed_out"));
  await new Promise((resolve) => setTimeout(resolve, 45));
  assert.ok(cleaned > 0);
});

test("a quote expiring after adapter construction blocks dispatch without a metadata refresh or inference", async (t) => {
  const now = Date.now;
  const quote = freeQuote();
  let calls = 0;
  const adapter = new OpenRouterAdapter({
    ...options(),
    freeQuote: quote,
    transport: {
      mode: "offline",
      async send() {
        calls++;
        return fixtureResponse(routerResponse());
      },
    },
  });
  Date.now = () => now() + 3601000;
  t.after(() => {
    Date.now = now;
  });
  await assert.rejects(adapter.generate(request));
  assert.equal(calls, 0);
});

test("cost-only response keeps token usage unavailable and cost metadata is runtime-validated", async () => {
  const { checkedAgentResult } = await import("../src/agent-result.js");
  const result = await new OpenRouterAdapter({
    ...options(),
    transport: offline({ ...routerResponse(), usage: { cost: 0 } }),
  }).generate(request);
  assert.equal(result.usage, undefined);
  assert.doesNotThrow(() => checkedAgentResult({ text: result.text, execution: result.execution }));
  for (const costUsd of [-1, NaN, Infinity, "0"])
    assert.throws(() =>
      checkedAgentResult({ text: "{}", execution: { ...result.execution, costUsd } }),
    );
});

import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { performance } from "node:perf_hooks";
import test from "node:test";
import {
  AdapterAgent,
  AgentExecutionError,
  AgentRegistry,
  FetchHttpTransport,
  HttpModelAdapter,
  JsonLineLogger,
  OpenAIAdapter,
  SequentialOrchestrator,
  VerificationEngine,
  textEqualsVerifier,
} from "../src/index.js";
import type { HttpResponse, HttpTransport, ModelRequest } from "../src/index.js";
import { fixtureResponse, offline, openAIResponse } from "./fixtures/http-fixtures.js";

const generation = { maxOutputTokens: 32 };
const request: ModelRequest = {
  model: "offline-fixture-model",
  instruction: "Return a candidate",
  input: "untrusted input",
  handoff: undefined,
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function fails(adapter: OpenAIAdapter, status: string, value: ModelRequest = request) {
  await assert.rejects(
    adapter.generate(value),
    (error) =>
      error instanceof AgentExecutionError &&
      error.execution.kind === "http" &&
      error.execution.status === status,
  );
}

test("live HTTP requests require separate explicit approval before reading credentials or sending", async () => {
  let calls = 0;
  const adapter = new OpenAIAdapter({
    generation,
    transport: {
      mode: "live",
      async send() {
        calls++;
        return fixtureResponse(openAIResponse());
      },
    },
  });
  await fails(adapter, "not_authorized");
  assert.equal(calls, 0);
});

test("offline fixtures need no key and receive explicit model, parameters, tool denial, and stateless flags", async () => {
  let calls = 0;
  const adapter = new OpenAIAdapter({
    generation: { maxOutputTokens: 12, temperature: 0.25, topP: 0.9 },
    transport: {
      mode: "offline",
      async send(value) {
        calls++;
        assert.equal(value.url, "https://api.openai.com/v1/responses");
        assert.equal(value.method, "POST");
        assert.equal(value.headers.authorization, undefined);
        const body = JSON.parse(value.body);
        assert.equal(body.model, request.model);
        assert.equal(body.instructions, request.instruction);
        assert.equal(body.max_output_tokens, 12);
        assert.equal(body.temperature, 0.25);
        assert.equal(body.top_p, 0.9);
        assert.deepEqual(body.tools, []);
        assert.equal(body.tool_choice, "none");
        assert.equal(body.parallel_tool_calls, false);
        assert.equal(body.store, false);
        assert.equal(body.stream, false);
        assert.equal(body.background, false);
        assert.deepEqual(JSON.parse(body.input[0].content[0].text), {
          input: "untrusted input",
          handoff: "verified handoff",
        });
        return fixtureResponse(openAIResponse());
      },
    },
  });
  const result = await adapter.generate({ ...request, handoff: "verified handoff" });
  assert.equal(result.text, "4");
  assert.deepEqual(result.usage, {
    inputTokens: 10,
    outputTokens: 3,
    totalTokens: 13,
    cachedInputTokens: 2,
    reasoningTokens: 1,
  });
  assert.equal(result.execution?.status, "succeeded");
  assert.equal(calls, 1);
});

test("API auth reads only the configured environment variable per approved request and is not cached", async (t) => {
  const name = "THALA_HTTP_TEST_KEY";
  const original = process.env[name];
  const synthetic = "synthetic-http-credential";
  process.env[name] = synthetic;
  t.after(() => {
    if (original === undefined) delete process.env[name];
    else process.env[name] = original;
  });
  let calls = 0;
  const adapter = new OpenAIAdapter({
    generation,
    apiKeyEnvironmentVariable: name,
    allowLiveRequests: true,
    transport: {
      mode: "live",
      async send(value) {
        calls++;
        assert.equal(value.headers.authorization, `Bearer ${synthetic}`);
        return fixtureResponse(openAIResponse());
      },
    },
  });
  const response = await adapter.generate(request);
  assert.ok(!JSON.stringify(response).includes(synthetic));
  delete process.env[name];
  await fails(adapter, "missing_credentials");
  assert.equal(calls, 1);
});

test("CLI authentication is never an API key fallback", async () => {
  let calls = 0;
  const adapter = new OpenAIAdapter({
    generation,
    allowLiveRequests: true,
    apiKeyEnvironmentVariable: "THALA_INTENTIONALLY_MISSING_API_KEY",
    transport: {
      mode: "live",
      async send() {
        calls++;
        return fixtureResponse(openAIResponse());
      },
    },
  });
  await fails(adapter, "missing_credentials");
  assert.equal(calls, 0);
});

test("blank, oversized, and header-injecting credentials are rejected without HTTP or disclosure", async (t) => {
  const name = "THALA_INVALID_HTTP_KEY";
  const original = process.env[name];
  t.after(() => {
    if (original === undefined) delete process.env[name];
    else process.env[name] = original;
  });
  let calls = 0;
  const adapter = new OpenAIAdapter({
    generation,
    allowLiveRequests: true,
    apiKeyEnvironmentVariable: name,
    transport: {
      mode: "live",
      async send() {
        calls++;
        return fixtureResponse(openAIResponse());
      },
    },
  });
  for (const value of [" ", "bad\nheader", "x".repeat(8193)]) {
    process.env[name] = value;
    await fails(adapter, "missing_credentials");
  }
  assert.equal(calls, 0);
});

for (const [code, status] of [
  [401, "unauthorized"],
  [403, "forbidden"],
  [429, "rate_limited"],
  [400, "http_error"],
  [500, "http_error"],
  [302, "http_error"],
] as const) {
  test(`HTTP ${code} is classified, cancelled, and never retried or echoed`, async () => {
    let calls = 0;
    let cancelled = 0;
    let bodyReads = 0;
    const adapter = new OpenAIAdapter({
      generation,
      transport: {
        mode: "offline",
        async send() {
          calls++;
          return {
            status: code,
            headers: { "retry-after": "2" },
            body: (async function* () {
              bodyReads++;
              yield new TextEncoder().encode("sensitive provider error");
            })(),
            cancel() {
              cancelled++;
            },
          };
        },
      },
    });
    await assert.rejects(adapter.generate(request), (error) => {
      assert.ok(error instanceof AgentExecutionError && error.execution.kind === "http");
      assert.equal(error.execution.status, status);
      assert.equal(error.execution.httpStatus, code);
      assert.equal(error.execution.retryAfterMs, 2000);
      assert.ok(!JSON.stringify(error).includes("sensitive provider error"));
      return true;
    });
    assert.equal(calls, 1);
    assert.equal(cancelled, 1);
    assert.equal(bodyReads, 0);
  });
}

test("network failures and body read errors are sanitized and never retried", async () => {
  for (const stage of ["send", "body"]) {
    let calls = 0;
    const adapter = new OpenAIAdapter({
      generation,
      transport: {
        mode: "offline",
        async send() {
          calls++;
          if (stage === "send") throw new Error("sensitive network diagnostic");
          return {
            status: 200,
            headers: { "content-type": "application/json" },
            body: (async function* () {
              throw new Error("sensitive body diagnostic");
              yield new Uint8Array();
            })(),
            cancel() {},
          };
        },
      },
    });
    await fails(adapter, "network_error");
    assert.equal(calls, 1);
  }
});

test("oversized requests fail before HTTP send and responses stop at advertised or observed bounds", async () => {
  let calls = 0;
  const transport: HttpTransport = {
    mode: "offline",
    async send() {
      calls++;
      return fixtureResponse(openAIResponse());
    },
  };
  await fails(new OpenAIAdapter({ generation, maxRequestBytes: 10, transport }), "request_limit");
  assert.equal(calls, 0);
  for (const headers of [{}, { "content-length": "1000000000" }]) {
    let cancelled = 0;
    const adapter = new OpenAIAdapter({
      generation,
      maxResponseBytes: 16,
      transport: {
        mode: "offline",
        async send() {
          return fixtureResponse(openAIResponse(), {
            headers,
            onCancel() {
              cancelled++;
            },
          });
        },
      },
    });
    await fails(adapter, "response_limit");
    assert.equal(cancelled, 1);
  }
});

test("truncated JSON, invalid UTF-8, and unsupported content types fail closed", async () => {
  for (const [bytes, headers, status] of [
    [new TextEncoder().encode("{"), {}, "malformed_response"],
    [new Uint8Array([0xff]), {}, "malformed_response"],
    [
      new TextEncoder().encode("{}"),
      { "content-type": "text/event-stream" },
      "unexpected_response",
    ],
  ] as const) {
    const adapter = new OpenAIAdapter({
      generation,
      transport: {
        mode: "offline",
        async send() {
          return fixtureResponse(null, { raw: bytes, headers: { ...headers } });
        },
      },
    });
    await fails(adapter, status);
  }
});

test("malformed transport envelopes and chunks do not leak invalid fields into diagnostics", async () => {
  for (const response of [
    null,
    { ...fixtureResponse(openAIResponse()), status: "sensitive-invalid-status" },
    { ...fixtureResponse(openAIResponse()), body: "sensitive-invalid-body" },
    {
      ...fixtureResponse(openAIResponse()),
      body: (async function* () {
        yield "sensitive-invalid-chunk";
      })(),
    },
  ]) {
    const adapter = new OpenAIAdapter({
      generation,
      transport: {
        mode: "offline",
        async send() {
          return response as unknown as HttpResponse;
        },
      },
    });
    await assert.rejects(adapter.generate(request), (error) => {
      assert.ok(
        error instanceof AgentExecutionError && error.execution.status === "malformed_response",
      );
      assert.ok(!JSON.stringify(error).includes("sensitive-invalid"));
      return true;
    });
  }
});

test("successful body consumption is bounded across many chunks, including split UTF-8", async () => {
  let cancelled = 0;
  const bytes = new TextEncoder().encode(JSON.stringify(openAIResponse("héllo 🐬")));
  const adapter = new OpenAIAdapter({
    generation,
    transport: {
      mode: "offline",
      async send() {
        return {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8" },
          body: (async function* () {
            for (const byte of bytes) yield new Uint8Array([byte]);
          })(),
          cancel() {
            cancelled++;
          },
        };
      },
    },
  });
  assert.equal((await adapter.generate(request)).text, "héllo 🐬");
  assert.equal(cancelled, 1);
});

const message = (content: unknown[]) => ({
  type: "message",
  status: "completed",
  role: "assistant",
  content,
});
const malformedCases: [string, unknown, string][] = [
  ["null", null, "malformed_response"],
  ["array", [], "malformed_response"],
  ["string", "nonempty response", "malformed_response"],
  ["wrong object", { ...openAIResponse(), object: "chat.completion" }, "malformed_response"],
  [
    "flattened SDK shortcut only",
    { object: "response", status: "completed", output_text: "4" },
    "malformed_response",
  ],
  [
    "failed status",
    { ...openAIResponse(), status: "failed", error: { message: "private diagnostic" } },
    "unexpected_response",
  ],
  ["in-progress status", { ...openAIResponse(), status: "in_progress" }, "unexpected_response"],
  [
    "incomplete output",
    {
      ...openAIResponse(),
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" },
    },
    "incomplete",
  ],
  [
    "tool call",
    {
      ...openAIResponse(),
      output: [{ type: "function_call", name: "untrusted", arguments: "{}" }],
    },
    "unexpected_response",
  ],
  [
    "unknown output type",
    { ...openAIResponse(), output: [{ type: "future_output" }] },
    "unexpected_response",
  ],
  [
    "refusal",
    { ...openAIResponse(), output: [message([{ type: "refusal", refusal: "No" }])] },
    "refused",
  ],
  [
    "audio",
    { ...openAIResponse(), output: [message([{ type: "audio", data: "untrusted" }])] },
    "unexpected_response",
  ],
  [
    "non-assistant role",
    {
      ...openAIResponse(),
      output: [{ ...message([{ type: "output_text", text: "4" }]), role: "user" }],
    },
    "malformed_response",
  ],
  [
    "non-string text",
    { ...openAIResponse(), output: [message([{ type: "output_text", text: { passed: true } }])] },
    "malformed_response",
  ],
  ["empty output", { ...openAIResponse(), output: [] }, "unexpected_response"],
  ["empty text", openAIResponse(""), "unexpected_response"],
  ["invalid usage", openAIResponse("4", { input_tokens: -1 }), "malformed_response"],
  ["string usage", openAIResponse("4", { output_tokens: "3" }), "malformed_response"],
  [
    "invalid detail counts",
    openAIResponse("4", { input_tokens: 1, input_tokens_details: { cached_tokens: 2 } }),
    "malformed_response",
  ],
  ["output token breach", openAIResponse("4", { output_tokens: 33 }), "unexpected_response"],
];
for (const [name, payload, status] of malformedCases)
  test(`rejects ${name} without interpreting it as task completion`, async () => {
    await fails(new OpenAIAdapter({ generation, transport: offline(payload) }), status);
  });

test("reasoning before text and split message content are normalized without assuming output[0]", async () => {
  const payload = {
    ...openAIResponse(),
    output: [
      { type: "reasoning", summary: [] },
      message([
        { type: "output_text", text: "THALA_" },
        { type: "output_text", text: "OK" },
      ]),
    ],
  };
  const response = await new OpenAIAdapter({ generation, transport: offline(payload) }).generate(
    request,
  );
  assert.equal(response.text, "THALA_OK");
  assert.ok(Object.isFrozen(response.usage));
  for (const usage of [null, {}, { input_tokens: 5 }]) {
    const result = await new OpenAIAdapter({
      generation,
      transport: offline(openAIResponse("4", usage)),
    }).generate(request);
    assert.deepEqual(
      result.usage,
      usage && "input_tokens" in usage ? { inputTokens: 5 } : undefined,
    );
  }
});

test(
  "cancellation and deadlines stop hanging sends and body reads and remove listeners",
  { timeout: 3000 },
  async () => {
    for (const stage of ["send", "body"] as const) {
      for (const stop of ["cancel", "deadline"] as const) {
        const caller = new AbortController();
        const started = deferred<void>();
        const lateSend = deferred<HttpResponse>();
        const lateBody = deferred<IteratorResult<Uint8Array>>();
        let capturedSignal: AbortSignal | undefined;
        let cancelled = 0;
        const response: HttpResponse = {
          status: 200,
          headers: { "content-type": "application/json" },
          body: {
            [Symbol.asyncIterator]() {
              return {
                next() {
                  started.resolve();
                  return lateBody.promise;
                },
              };
            },
          },
          cancel() {
            cancelled++;
          },
        };
        const adapter = new OpenAIAdapter({
          generation,
          timeoutMs: stop === "deadline" ? 20 : 1000,
          transport: {
            mode: "offline",
            async send(value) {
              capturedSignal = value.signal;
              if (stage === "send") {
                started.resolve();
                return lateSend.promise;
              }
              return response;
            },
          },
        });
        const pending = adapter.generate({ ...request, signal: caller.signal });
        await started.promise;
        if (stop === "cancel") caller.abort("sensitive caller reason");
        await assert.rejects(
          pending,
          (error) =>
            error instanceof AgentExecutionError &&
            error.execution.status === (stop === "cancel" ? "cancelled" : "timed_out"),
        );
        assert.ok(capturedSignal?.aborted);
        assert.equal(getEventListeners(caller.signal, "abort").length, 0);
        if (stage === "send") lateSend.resolve(response);
        else lateBody.reject(new Error("late body failure"));
        await new Promise<void>((resolve) => setImmediate(resolve));
        assert.ok(cancelled >= 1);
      }
    }
  },
);

test("deadline wins an overdue completed response even when timer delivery is delayed", async (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const adapter = new OpenAIAdapter({
    generation,
    timeoutMs: 10,
    transport: {
      mode: "offline",
      async send() {
        now = 11;
        return fixtureResponse(openAIResponse());
      },
    },
  });
  await fails(adapter, "timed_out");
});

test("pre-aborted and zero-budget requests do not reach the transport", async () => {
  let calls = 0;
  const transport: HttpTransport = {
    mode: "offline",
    async send() {
      calls++;
      return fixtureResponse(openAIResponse());
    },
  };
  const caller = new AbortController();
  caller.abort();
  await fails(new OpenAIAdapter({ generation, transport }), "cancelled", {
    ...request,
    signal: caller.signal,
  });
  await fails(new OpenAIAdapter({ generation, transport, timeoutMs: 0 }), "timed_out");
  assert.equal(calls, 0);
});

test("native fetch options and cancellation are verified against an injected fetch fixture only", async (t) => {
  const synthetic = "synthetic-fetch-credential";
  const name = "THALA_FETCH_TEST_KEY";
  const original = process.env[name];
  process.env[name] = synthetic;
  t.after(() => {
    if (original === undefined) delete process.env[name];
    else process.env[name] = original;
  });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    calls++;
    assert.equal(init.redirect, "manual");
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal((init.headers as Record<string, string>).authorization, `Bearer ${synthetic}`);
    return new Response(JSON.stringify(openAIResponse()), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  const adapter = new OpenAIAdapter({
    generation,
    transport: new FetchHttpTransport(),
    allowLiveRequests: true,
    apiKeyEnvironmentVariable: name,
  });
  assert.equal((await adapter.generate(request)).text, "4");
  assert.equal(calls, 1);
});

test("invalid models, limits, sampling values, endpoints, and credential selectors fail before HTTP", async () => {
  for (const value of [0, -1, Infinity, 1.5, 1_000_001])
    assert.throws(
      () => new OpenAIAdapter({ generation: { maxOutputTokens: value } }),
      /maxOutputTokens/,
    );
  for (const options of [
    { temperature: NaN },
    { temperature: 3 },
    { topP: -1 },
    { topP: Infinity },
  ])
    assert.throws(() => new OpenAIAdapter({ generation: { ...generation, ...options } }));
  for (const value of [0, -1, Infinity, 0.5])
    assert.throws(() => new OpenAIAdapter({ generation, maxResponseBytes: value }));
  assert.throws(() => new OpenAIAdapter({ generation, apiKeyEnvironmentVariable: "BAD-NAME" }));
  const protocol = {
    endpoint: "http://unsafe.invalid",
    authentication: {
      environmentVariable: "TEST_KEY",
      headerName: "authorization",
      prefix: "Bearer ",
    },
    encode: () => ({}),
    decode: () => ({ text: "4" }),
  };
  assert.throws(() => new HttpModelAdapter(protocol, { generation }), /HTTPS/);
  const adapter = new OpenAIAdapter({ generation, transport: offline(openAIResponse()) });
  for (const model of ["", "bad\nmodel"])
    await assert.rejects(adapter.generate({ ...request, model }));
});

test("HTTP model responses retain usage and still require independent verification for handoffs", async () => {
  const lines: string[] = [];
  let calls = 0;
  const adapter = new OpenAIAdapter({
    generation,
    transport: {
      mode: "offline",
      async send(value) {
        calls++;
        const body = JSON.parse(value.body);
        const input = JSON.parse(body.input[0].content[0].text);
        if (calls === 2) assert.equal(input.handoff, "4");
        return fixtureResponse(openAIResponse(calls === 2 ? "5" : "4"));
      },
    },
  });
  const registry = new AgentRegistry();
  registry.register(
    new AdapterAgent(
      { id: "api", description: "Offline API fixture", model: request.model },
      adapter,
    ),
  );
  const engine = new SequentialOrchestrator(
    registry,
    new JsonLineLogger((line) => {
      lines.push(line);
    }),
    new VerificationEngine([textEqualsVerifier]),
  );
  const task = {
    id: "first",
    agentId: "api",
    instruction: "Calculate",
    input: "",
    acceptanceCriteria: [
      { id: "exact", description: "Exact answer", verifierId: "text.equals", expected: "4" },
    ],
  };
  const result = await engine.run([
    task,
    { ...task, id: "second", handoffFrom: "first" },
    { ...task, id: "never", handoffFrom: "second" },
  ]);
  assert.deepEqual(
    result.results.map((item) => item.status),
    ["succeeded", "failed", "skipped"],
  );
  assert.equal(result.results[0]?.execution?.kind, "http");
  assert.equal(result.results[0]?.usage?.inputTokens, 10);
  assert.equal(calls, 2);
  const second = result.results[1];
  assert.ok(second?.status === "failed" && second.failureKind === "verification");
  assert.equal(second.usage?.outputTokens, 3);
  assert.ok(!lines.join("").includes("inputTokens"));
});

test("errors, response bodies, headers, and exact credential echoes are not exposed", async (t) => {
  const name = "THALA_PRIVATE_TEST_KEY";
  const secret = "synthetic-private-credential";
  const original = process.env[name];
  process.env[name] = secret;
  t.after(() => {
    if (original === undefined) delete process.env[name];
    else process.env[name] = original;
  });
  for (const mode of ["network", "provider", "echo"] as const) {
    const lines: string[] = [];
    const adapter = new OpenAIAdapter({
      generation,
      allowLiveRequests: true,
      apiKeyEnvironmentVariable: name,
      transport: {
        mode: "live",
        async send() {
          if (mode === "network") throw new Error(secret);
          if (mode === "provider")
            return fixtureResponse({ error: { message: secret } }, { status: 401 });
          return fixtureResponse(openAIResponse(secret));
        },
      },
    });
    const registry = new AgentRegistry();
    registry.register(
      new AdapterAgent({ id: "api", description: "Fixture", model: request.model }, adapter),
    );
    const engine = new SequentialOrchestrator(
      registry,
      new JsonLineLogger((line) => {
        lines.push(line);
      }),
      new VerificationEngine([textEqualsVerifier]),
    );
    const result = await engine.run([
      {
        id: "test",
        agentId: "api",
        instruction: "Answer",
        input: "",
        acceptanceCriteria: [
          { id: "exact", description: "Exact answer", verifierId: "text.equals", expected: "4" },
        ],
      },
    ]);
    assert.equal(result.status, "failed");
    assert.ok(!JSON.stringify(result).includes(secret));
    assert.ok(!lines.join("").includes(secret));
    assert.ok(!JSON.stringify(result).includes("authorization"));
  }
});

test(
  "HTTP-only deadlines retain typed outcomes through orchestration",
  { timeout: 2000 },
  async () => {
    const adapter = new OpenAIAdapter({
      generation,
      timeoutMs: 15,
      transport: { mode: "offline", send: async () => new Promise<HttpResponse>(() => {}) },
    });
    const registry = new AgentRegistry();
    registry.register(
      new AdapterAgent(
        { id: "api", description: "Hanging fixture", model: request.model },
        adapter,
      ),
    );
    const engine = new SequentialOrchestrator(
      registry,
      new JsonLineLogger(() => {}),
      new VerificationEngine([textEqualsVerifier]),
    );
    const result = await engine.run([
      {
        id: "hang",
        agentId: "api",
        instruction: "Answer",
        input: "",
        acceptanceCriteria: [
          { id: "exact", description: "Answer", verifierId: "text.equals", expected: "4" },
        ],
      },
    ]);
    const first = result.results[0];
    assert.ok(first?.status === "timed_out" && first.scope === "http");
    assert.equal(first.execution?.status, "timed_out");
  },
);

test("run cancellation wins late HTTP completion and cannot trigger a downstream handoff", async () => {
  const caller = new AbortController();
  const started = deferred<void>();
  const late = deferred<HttpResponse>();
  let calls = 0;
  let cancelled = 0;
  const adapter = new OpenAIAdapter({
    generation,
    transport: {
      mode: "offline",
      async send() {
        calls++;
        started.resolve();
        return late.promise;
      },
    },
  });
  const registry = new AgentRegistry();
  registry.register(
    new AdapterAgent({ id: "api", description: "Late fixture", model: request.model }, adapter),
  );
  const lines: string[] = [];
  const engine = new SequentialOrchestrator(
    registry,
    new JsonLineLogger((line) => {
      lines.push(line);
    }),
    new VerificationEngine([textEqualsVerifier]),
  );
  const task = {
    id: "first",
    agentId: "api",
    instruction: "Answer",
    input: "",
    acceptanceCriteria: [
      { id: "exact", description: "Exact answer", verifierId: "text.equals", expected: "4" },
    ],
  };
  const running = engine.run([task, { ...task, id: "next", handoffFrom: "first" }], {
    signal: caller.signal,
  });
  await started.promise;
  caller.abort();
  const result = await running;
  assert.equal(result.status, "cancelled");
  assert.equal(result.results[1]?.status, "skipped");
  const snapshot = JSON.stringify({ result, lines });
  late.resolve(
    fixtureResponse(openAIResponse(), {
      onCancel() {
        cancelled++;
      },
    }),
  );
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(JSON.stringify({ result, lines }), snapshot);
  assert.equal(cancelled, 1);
  assert.equal(calls, 1);
  assert.equal(getEventListeners(caller.signal, "abort").length, 0);
});

test("HTTP scopes release native timers and listeners on all terminal paths", async () => {
  for (const mode of ["success", "provider", "network", "malformed"] as const) {
    const caller = new AbortController();
    const before = process.getActiveResourcesInfo().filter((item) => item === "Timeout").length;
    const adapter = new OpenAIAdapter({
      generation,
      timeoutMs: 60_000,
      transport: {
        mode: "offline",
        async send() {
          if (mode === "network") throw new Error("failure");
          return fixtureResponse(mode === "malformed" ? {} : openAIResponse(), {
            status: mode === "provider" ? 429 : 200,
          });
        },
      },
    });
    if (mode === "success") await adapter.generate({ ...request, signal: caller.signal });
    else await assert.rejects(adapter.generate({ ...request, signal: caller.signal }));
    assert.equal(getEventListeners(caller.signal, "abort").length, 0);
    assert.equal(
      process.getActiveResourcesInfo().filter((item) => item === "Timeout").length,
      before,
    );
  }
});

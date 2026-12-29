import test from "node:test";
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import {
  GeminiAdapter,
  OllamaAdapter,
  OLLAMA_ORIGIN,
  HttpModelAdapter,
  AgentRegistry,
  AdapterAgent,
  SequentialOrchestrator,
  JsonLineLogger,
  VerificationEngine,
  textEqualsVerifier,
} from "../src/index.js";
import type { HttpTransport, HttpResponse, ModelRequest, HttpModelOptions } from "../src/index.js";
import { fixtureResponse } from "./fixtures/http-fixtures.js";
const request: ModelRequest = {
    model: "fixture-model",
    instruction: "Return a JSON proposal; no tools.",
    input: "{}",
    handoff: undefined,
  },
  generation = { maxOutputTokens: 32 };
const gemini = (text = '{"proposal":"OK"}') => ({
  candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ text }] } }],
  usageMetadata: {
    promptTokenCount: 4,
    candidatesTokenCount: 5,
    thoughtsTokenCount: 2,
    totalTokenCount: 11,
  },
});
const ollama = (text = '{"proposal":"OK"}') => ({
  model: "fixture-model",
  response: text,
  done: true,
  done_reason: "stop",
  prompt_eval_count: 4,
  eval_count: 5,
});
const factories = [
  {
    name: "Gemini",
    payload: gemini,
    create: (o: HttpModelOptions) => new GeminiAdapter({ model: request.model, ...o }),
  },
  {
    name: "Ollama",
    payload: ollama,
    create: (o: HttpModelOptions) =>
      new OllamaAdapter({
        approvedOrigin: OLLAMA_ORIGIN,
        approvedModels: [request.model],
        localModelsReviewed: true,
        ...o,
      }),
  },
];
for (const f of factories) {
  test(`${f.name}: bounded proposal request has no tools, uses explicit tokens and normalizes usage`, async () => {
    let calls = 0;
    const transport: HttpTransport = {
      mode: "offline",
      async send(r) {
        calls++;
        const body = JSON.parse(r.body);
        assert.equal(r.headers.authorization, undefined);
        if (f.name === "Gemini") {
          assert.equal(body.generationConfig.maxOutputTokens, 32);
          assert.equal(body.generationConfig.responseMimeType, "application/json");
          assert.deepEqual(body.tools, []);
          assert.match(
            r.url,
            /^https:\/\/generativelanguage.googleapis.com\/v1beta\/models\/fixture-model:generateContent$/,
          );
        } else {
          assert.equal(r.url, OLLAMA_ORIGIN + "/api/generate");
          assert.equal(body.options.num_predict, 32);
          assert.equal(body.stream, false);
          assert.equal(body.think, false);
          assert.equal(body.keep_alive, 0);
          assert.equal(body.tools, undefined);
        }
        return fixtureResponse(f.payload());
      },
    };
    const result = await f.create({ generation, transport }).generate(request);
    assert.equal(result.text, '{"proposal":"OK"}');
    assert.equal(result.usage?.inputTokens, 4);
    assert.equal(result.usage?.outputTokens, f.name === "Gemini" ? 7 : 5);
    assert.equal(result.execution?.status, "succeeded");
    assert.equal(calls, 1);
  });
  test(`${f.name}: live transport needs explicit authorization before any dispatch`, async () => {
    let calls = 0;
    const adapter = f.create({
      generation,
      transport: {
        mode: "live",
        async send() {
          calls++;
          return fixtureResponse(f.payload());
        },
      },
    });
    await assert.rejects(adapter.generate(request), /not_authorized/);
    assert.equal(calls, 0);
  });
  for (const status of [401, 403, 429, 503])
    test(`${f.name}: HTTP ${status} fails once without raw body or retry`, async () => {
      let calls = 0;
      const adapter = f.create({
        generation,
        transport: {
          mode: "offline",
          async send() {
            calls++;
            return fixtureResponse({ error: "sensitive fixture body" }, { status });
          },
        },
      });
      await assert.rejects(
        adapter.generate(request),
        (e) => e instanceof Error && !e.message.includes("sensitive"),
      );
      assert.equal(calls, 1);
    });
  test(`${f.name}: malformed JSON, non-JSON, nonobject text and over-limit output reject`, async () => {
    for (const payload of [{}, f.payload("not JSON"), f.payload("[]")])
      await assert.rejects(
        f
          .create({
            generation,
            transport: {
              mode: "offline",
              async send() {
                return fixtureResponse(payload);
              },
            },
          })
          .generate(request),
      );
    await assert.rejects(
      f
        .create({
          generation,
          maxResponseBytes: 10,
          transport: {
            mode: "offline",
            async send() {
              return fixtureResponse(f.payload());
            },
          },
        })
        .generate(request),
      /response_limit/,
    );
    await assert.rejects(
      f
        .create({
          generation,
          transport: {
            mode: "offline",
            async send() {
              throw Error("private network detail");
            },
          },
        })
        .generate(request),
      /network_error/,
    );
  });
  test(`${f.name}: cancellation, deadline and late asynchronous replies clean up and cannot succeed`, async () => {
    for (const cancel of [true, false]) {
      const caller = new AbortController();
      let resolve!: (r: HttpResponse) => void,
        started!: () => void,
        cleaned = 0;
      const ready = new Promise<void>((r) => {
        started = r;
      });
      const pending = new Promise<HttpResponse>((r) => {
        resolve = r;
      });
      const adapter = f.create({
        generation,
        timeoutMs: cancel ? 1000 : 15,
        transport: {
          mode: "offline",
          async send() {
            started();
            return pending;
          },
        },
      });
      const execution = adapter.generate({ ...request, signal: caller.signal });
      await ready;
      if (cancel) caller.abort();
      await assert.rejects(execution, cancel ? /cancelled/ : /timed_out/);
      resolve(
        fixtureResponse(f.payload(), {
          onCancel() {
            cleaned++;
          },
        }),
      );
      await new Promise((r) => setImmediate(r));
      assert.equal(cleaned, 1);
      assert.equal(getEventListeners(caller.signal, "abort").length, 0);
    }
  });
  test(`${f.name}: plausible JSON success cannot bypass independent task verification`, async () => {
    const registry = new AgentRegistry();
    registry.register(
      new AdapterAgent(
        { id: "provider", description: "Offline provider fixture", model: request.model },
        f.create({
          generation,
          transport: {
            mode: "offline",
            async send() {
              return fixtureResponse(f.payload('{"success":true}'));
            },
          },
        }),
      ),
    );
    const engine = new SequentialOrchestrator(
      registry,
      new JsonLineLogger(() => {}),
      new VerificationEngine([textEqualsVerifier]),
    );
    const result = await engine.run([
      {
        id: "proposal",
        agentId: "provider",
        instruction: request.instruction,
        input: "",
        acceptanceCriteria: [
          {
            id: "host-reference",
            description: "Independent reference",
            verifierId: "text.equals",
            expected: '{"proposal":"OK"}',
          },
        ],
      },
    ]);
    assert.equal(result.status, "failed");
    assert.equal(result.results[0]?.status, "failed");
    assert.equal(
      result.results[0] && "failureKind" in result.results[0]
        ? result.results[0].failureKind
        : undefined,
      "verification",
    );
  });
}
test("Gemini rejects tools, truncation, negative usage and suppresses thought parts", async () => {
  for (const payload of [
    {
      ...gemini(),
      candidates: [
        {
          finishReason: "STOP",
          content: { role: "model", parts: [{ functionCall: { name: "exec" } }] },
        },
      ],
    },
    { ...gemini(), candidates: [{ finishReason: "MAX_TOKENS" }] },
    { ...gemini(), usageMetadata: { candidatesTokenCount: 100 } },
    { ...gemini(), usageMetadata: { promptTokenCount: -1 } },
  ])
    await assert.rejects(
      new GeminiAdapter({
        model: request.model,
        generation,
        transport: {
          mode: "offline",
          async send() {
            return fixtureResponse(payload);
          },
        },
      }).generate(request),
    );
  const p = gemini();
  p.candidates[0]!.content.parts.unshift({ text: "private thoughts", thought: true } as {
    text: string;
  });
  const r = await new GeminiAdapter({
    model: request.model,
    generation,
    transport: {
      mode: "offline",
      async send() {
        return fixtureResponse(p);
      },
    },
  }).generate(request);
  assert.equal(r.text, '{"proposal":"OK"}');
  assert.throws(() => new GeminiAdapter({ model: "../path", generation }));
});
test("Gemini credentials are fixed, environment-only and not reflected", async (t) => {
  const old = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  t.after(() => {
    if (old === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = old;
  });
  let calls = 0;
  const transport: HttpTransport = {
    mode: "live",
    async send(r) {
      calls++;
      assert.equal(r.headers["x-goog-api-key"], "fixture-gemini-secret");
      assert.equal(r.headers.authorization, undefined);
      return fixtureResponse(gemini());
    },
  };
  const a = new GeminiAdapter({
    model: request.model,
    generation,
    allowLiveRequests: true,
    transport,
  });
  await assert.rejects(a.generate(request), /missing_credentials/);
  assert.equal(calls, 0);
  process.env.GEMINI_API_KEY = "fixture-gemini-secret";
  await a.generate(request);
  assert.equal(calls, 1);
});
test("Ollama rejects arbitrary endpoints, cloud names, unreviewed models and tool output", async () => {
  for (const origin of [
    "http://localhost:11434",
    "http://127.0.0.1:5173",
    "https://ollama.com",
    "http://127.0.0.1:11434/",
  ])
    assert.throws(
      () =>
        new OllamaAdapter({
          approvedOrigin: origin,
          approvedModels: ["model"],
          localModelsReviewed: true,
          generation,
        }),
    );
  assert.throws(
    () =>
      new OllamaAdapter({
        approvedOrigin: OLLAMA_ORIGIN,
        approvedModels: ["model:cloud"],
        localModelsReviewed: true,
        generation,
      }),
  );
  assert.throws(
    () =>
      new OllamaAdapter({
        approvedOrigin: OLLAMA_ORIGIN,
        approvedModels: ["model"],
        localModelsReviewed: false,
        generation,
      }),
  );
  for (const payload of [
    { ...ollama(), done: false },
    { ...ollama(), done_reason: "length" },
    { ...ollama(), tool_calls: [{}] },
    { ...ollama(), thinking: "hidden" },
    { ...ollama(), eval_count: 100 },
    { ...ollama(), model: "unexpected" },
  ])
    await assert.rejects(
      factories[1]!
        .create({
          generation,
          transport: {
            mode: "offline",
            async send() {
              return fixtureResponse(payload);
            },
          },
        })
        .generate(request),
    );
});
test("generic HTTP authentication exception cannot expose other local services", () => {
  for (const endpoint of [
    "http://127.0.0.1:11434/api/tags",
    "http://127.0.0.1:4173/api/generate",
    "https://example.invalid/generate",
  ])
    assert.throws(
      () =>
        new HttpModelAdapter(
          { endpoint, authentication: null, encode: () => ({}), decode: () => ({ text: "x" }) },
          { generation },
        ),
    );
});

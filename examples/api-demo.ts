import {
  AdapterAgent,
  AgentRegistry,
  JsonLineLogger,
  OpenAIAdapter,
  SequentialOrchestrator,
  VerificationEngine,
  textEqualsVerifier,
} from "../src/index.js";
import type { HttpTransport } from "../src/index.js";

// In-memory fixture only: no fetch, environment credential read, CLI, paid service, or network.
const transport: HttpTransport = {
  mode: "offline",
  async send(request) {
    request.signal.throwIfAborted();
    const body = JSON.parse(request.body) as { input: { content: { text: string }[] }[] };
    const data = JSON.parse(body.input[0]!.content[0]!.text) as {
      input: string;
      handoff: string | null;
    };
    const text = data.handoff === null ? data.input : `Reviewed: ${data.handoff}`;
    const bytes = new TextEncoder().encode(
      JSON.stringify({
        object: "response",
        status: "completed",
        error: null,
        incomplete_details: null,
        output: [
          { type: "reasoning", summary: [] },
          {
            type: "message",
            role: "assistant",
            status: "completed",
            content: [{ type: "output_text", text }],
          },
        ],
        usage: {
          input_tokens: 10,
          output_tokens: 4,
          total_tokens: 14,
          input_tokens_details: { cached_tokens: 0 },
          output_tokens_details: { reasoning_tokens: 1 },
        },
      }),
    );
    return {
      status: 200,
      headers: { "content-type": "application/json" },
      body: (async function* () {
        yield bytes;
      })(),
      cancel() {},
    };
  },
};
const adapter = new OpenAIAdapter({ transport, generation: { maxOutputTokens: 32 } });
const registry = new AgentRegistry();
for (const id of ["writer", "reviewer"])
  registry.register(
    new AdapterAgent(
      { id, description: `Offline API ${id}`, model: "offline-openai-fixture" },
      adapter,
    ),
  );
const engine = new SequentialOrchestrator(
  registry,
  new JsonLineLogger((line) => {
    process.stderr.write(line);
  }),
  new VerificationEngine([textEqualsVerifier]),
);
const result = await engine.run(
  [
    {
      id: "answer",
      agentId: "writer",
      instruction: "Return supplied candidate",
      input: "4",
      acceptanceCriteria: [
        {
          id: "exact-answer",
          description: "Must equal four",
          verifierId: "text.equals",
          expected: "4",
        },
      ],
    },
    {
      id: "review",
      agentId: "reviewer",
      instruction: "Acknowledge verified handoff",
      input: "",
      handoffFrom: "answer",
      acceptanceCriteria: [
        {
          id: "exact-review",
          description: "Must acknowledge handoff",
          verifierId: "text.equals",
          expected: "Reviewed: 4",
        },
      ],
    },
  ],
  { timeoutMs: 1000, taskTimeoutMs: 500 },
);
console.log(JSON.stringify(result, null, 2));
if (result.status !== "succeeded") process.exitCode = 1;

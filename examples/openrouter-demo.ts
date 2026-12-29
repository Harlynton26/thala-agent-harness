import {
  AdapterAgent,
  AgentRegistry,
  JsonLineLogger,
  OpenRouterAdapter,
  OPENROUTER_FREE_MODEL,
  OPENROUTER_FREE_ENDPOINT,
  SequentialOrchestrator,
  VerificationEngine,
  textEqualsVerifier,
} from "../src/index.js";
import type { HttpTransport } from "../src/index.js";
const plan = JSON.stringify({
  plan: [
    "Propose answer.mjs",
    "Human reviews exact bytes",
    "Functional execution remains separate",
  ],
});
const proposal = JSON.stringify({
  files: [{ path: "answer.mjs", content: "export const answer = 42;\n" }],
});
const review = JSON.stringify({
  findings: [],
  limitation: "Offline fixture opinion; not independent functional verification.",
});
const outputs = [plan, proposal, review];
let calls = 0;
const transport: HttpTransport = {
  mode: "offline",
  async send(request) {
    request.signal.throwIfAborted();
    const content = outputs[calls++];
    if (!content) throw new Error("Offline request budget exceeded");
    const bytes = new TextEncoder().encode(
      JSON.stringify({
        object: "chat.completion",
        model: OPENROUTER_FREE_MODEL,
        choices: [{ finish_reason: "stop", message: { role: "assistant", content } }],
        usage: { prompt_tokens: 10, completion_tokens: 16, total_tokens: 26, cost: 0 },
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
const adapter = new OpenRouterAdapter({
  transport,
  freeQuote: {
    model: OPENROUTER_FREE_MODEL,
    endpoint: OPENROUTER_FREE_ENDPOINT,
    checkedAt: new Date().toISOString(),
    pricing: { prompt: "0", completion: "0" },
    endpointPricing: { prompt: "0", completion: "0" },
    supportedParameters: [
      "max_tokens",
      "response_format",
      "tools",
      "tool_choice",
      "parallel_tool_calls",
    ],
  },
  generation: { maxOutputTokens: 256 },
});
const registry = new AgentRegistry();
for (const id of ["architect", "developer", "reviewer"])
  registry.register(
    new AdapterAgent(
      { id, description: `Offline simulated ${id}`, model: OPENROUTER_FREE_MODEL },
      adapter,
    ),
  );
const engine = new SequentialOrchestrator(
  registry,
  new JsonLineLogger((line) => process.stderr.write(line)),
  new VerificationEngine([textEqualsVerifier]),
);
const tasks = ["architecture", "implementation", "review"].map((id, index) => ({
  id,
  agentId: ["architect", "developer", "reviewer"][index]!,
  instruction: "Offline fixed fixture only; return JSON data and do not execute project code.",
  input: "Offline fixture request",
  ...(index
    ? {
        handoffFrom: ["architecture", "implementation"][index - 1]!,
        handoffContract: [
          {
            id: "handoff",
            description: "Match independent offline fixture bytes only",
            verifierId: "text.equals",
            expected: outputs[index - 1]!,
            referenceId: "offline/openrouter/handoff-v1",
          },
        ],
      }
    : {}),
  acceptanceCriteria: [
    {
      id: "fixture",
      description: "Match independent offline fixture bytes only; no semantic correctness claim.",
      verifierId: "text.equals",
      expected: outputs[index]!,
      referenceId: "offline/openrouter/output-v1",
    },
  ],
}));
const result = await engine.run(tasks, { timeoutMs: 5000, taskTimeoutMs: 1000 });
console.log(
  JSON.stringify(
    {
      mode: "offline-simulation",
      liveRequests: 0,
      fixtureRequests: calls,
      filesApplied: 0,
      projectCodeExecuted: false,
      result,
    },
    null,
    2,
  ),
);
if (result.status !== "succeeded" || calls !== 3) process.exitCode = 1;

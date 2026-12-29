import {
  AgentRegistry,
  JsonLineLogger,
  MockAgent,
  MockModelAdapter,
  SequentialOrchestrator,
  VerificationEngine,
  textEqualsVerifier,
  textIncludesVerifier,
} from "../src/index.js";

const registry = new AgentRegistry();
const adapter = new MockModelAdapter();
for (const id of ["planner", "reviewer"]) {
  registry.register(
    new MockAgent({ id, description: `Mock ${id}`, model: "offline-mock" }, adapter),
  );
}
// JSON events go to stderr; the collected result goes to stdout.
const checks = new VerificationEngine([textEqualsVerifier, textIncludesVerifier]);
const engine = new SequentialOrchestrator(
  registry,
  new JsonLineLogger((line) => {
    process.stderr.write(line);
  }),
  checks,
);
const result = await engine.run(
  [
    {
      id: "draft",
      agentId: "planner",
      instruction: "Draft a plan",
      input: "Build a provider-independent harness",
      acceptanceCriteria: [
        {
          id: "draft-contract",
          description: "Mock produces the agreed draft",
          verifierId: "text.equals",
          expected: "[offline-mock] Draft a plan: Build a provider-independent harness",
        },
      ],
    },
    {
      id: "review",
      agentId: "reviewer",
      instruction: "Review the plan",
      input: "Check scope and testability",
      handoffFrom: "draft",
      acceptanceCriteria: [
        {
          id: "review-request",
          description: "Review contains the requested check",
          verifierId: "text.includes",
          expected: "Check scope and testability",
        },
        {
          id: "draft-handoff",
          description: "Review receives the exact draft",
          verifierId: "text.includes",
          expected: "Handoff: [offline-mock] Draft a plan: Build a provider-independent harness",
        },
      ],
    },
  ],
  { timeoutMs: 5_000, taskTimeoutMs: 1_000 },
);
console.log(JSON.stringify(result, null, 2));
if (result.status !== "succeeded") process.exitCode = 1;

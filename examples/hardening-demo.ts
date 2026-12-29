import {
  AgentRegistry,
  JsonLineLogger,
  SequentialOrchestrator,
  VerificationEngine,
  textEqualsVerifier,
  numericVerifier,
  jsonSchemaVerifier,
} from "../src/index.js";
import type { AcceptanceCriterion, OrchestrationPolicy, TaskSpec } from "../src/index.js";

// Independent host policy and host inventory observation, never agent-supplied success.
const criterion = (
  id: string,
  expected: string,
  verifierId = "text.equals",
): AcceptanceCriterion => ({
  id,
  expected,
  verifierId,
  description: id,
  referenceId: "offline/catalog/CORAL-9/v1",
});
const schema = JSON.stringify({
  type: "object",
  properties: { sku: { type: "string", enum: ["CORAL-9"] }, count: { type: "integer", enum: [7] } },
  required: ["sku", "count"],
  additionalProperties: false,
});
const numeric: AcceptanceCriterion = {
  ...criterion("count", "7", "number.close"),
  policy: {
    kind: "decimal",
    absoluteTolerance: "0",
    relativeTolerance: "0",
    trim: false,
    allowExponent: false,
  },
};
const observation = { ...criterion("inventory", "available"), observationId: "catalog" };
const policy: OrchestrationPolicy = {
  requireTaskPolicies: true,
  tasks: [
    { taskId: "inspect", acceptanceCriteria: [criterion("payload", schema, "json.schema")] },
    {
      taskId: "count",
      acceptanceCriteria: [numeric, observation],
      handoff: {
        fromTaskId: "inspect",
        acceptanceCriteria: [criterion("ticket", schema, "json.schema")],
      },
    },
  ],
};
const tasks: TaskSpec[] = [
  {
    id: "inspect",
    agentId: "inspector",
    instruction: "Return the offline inventory record",
    input: "",
    acceptanceCriteria: [criterion("payload", schema, "json.schema")],
  },
  {
    id: "count",
    agentId: "counter",
    instruction: "Return only the count",
    input: "",
    handoffFrom: "inspect",
    acceptanceCriteria: [numeric, observation],
  },
];
for (const available of [true, false]) {
  const registry = new AgentRegistry();
  registry.register({
    config: { id: "inspector", description: "Offline inventory mock", model: "mock" },
    execute: async () => '{"count":7,"sku":"CORAL-9"}',
  });
  registry.register({
    config: { id: "counter", description: "Offline count mock", model: "mock" },
    execute: async () => "7.000",
  });
  const verifier = new VerificationEngine(
    [textEqualsVerifier, numericVerifier, jsonSchemaVerifier],
    [
      {
        id: "catalog",
        description: "Independent host inventory snapshot",
        async observe({ signal }) {
          signal.throwIfAborted();
          return available ? "available" : undefined;
        },
      },
    ],
  );
  const result = await new SequentialOrchestrator(
    registry,
    new JsonLineLogger((line) => process.stderr.write(line)),
    verifier,
    policy,
  ).run(tasks, { timeoutMs: 1000 });
  console.log(
    JSON.stringify(
      { mode: "offline", independentObservationAvailable: available, result },
      null,
      2,
    ),
  );
  if (result.status !== (available ? "succeeded" : "failed"))
    throw new Error("Unexpected hardening demonstration outcome");
}

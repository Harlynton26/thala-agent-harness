import assert from "node:assert/strict";
import test from "node:test";
import {
  AgentRegistry,
  MemoryLogger,
  SequentialOrchestrator,
  VerificationEngine,
  textEqualsVerifier,
  textIncludesVerifier,
} from "../src/index.js";
import type {
  AcceptanceCriterion,
  Agent,
  TaskSpec,
  Verifier,
  VerifierResult,
} from "../src/index.js";

const criterion: AcceptanceCriterion = {
  id: "answer",
  description: "Answer must equal four",
  verifierId: "text.equals",
  expected: "4",
};
const task: TaskSpec = {
  id: "calculate",
  agentId: "calculator",
  instruction: "What is 2 + 2?",
  input: "",
  acceptanceCriteria: [criterion],
};
const evidence = [{ description: "Observed answer comparison", expected: "4", actual: "4" }];

function setup(check: Verifier = textEqualsVerifier, output: unknown = "4") {
  let calls = 0;
  const registry = new AgentRegistry();
  registry.register({
    config: { id: "calculator", description: "Fixture", model: "mock" },
    async execute() {
      calls++;
      return output as string;
    },
  });
  const logger = new MemoryLogger();
  const verification = new VerificationEngine([check]);
  return {
    registry,
    logger,
    verification,
    engine: new SequentialOrchestrator(registry, logger, verification),
    calls: () => calls,
  };
}

test("deterministic built-in verifiers can execute independently of agents and orchestration", async () => {
  const engine = new VerificationEngine([textEqualsVerifier, textIncludesVerifier]);
  const first = await engine.verify([criterion], "4");
  assert.deepEqual(first, await engine.verify([criterion], "4"));
  assert.equal(first.status, "passed");
  assert.deepEqual(first.criteria[0]?.evidence, [
    { description: "Exact text comparison", expected: "4", actual: "4" },
  ]);
  assert.equal((await engine.verify([criterion], "four")).status, "failed");
  const includes = { ...criterion, verifierId: "text.includes", expected: "answer: 4" };
  assert.equal((await engine.verify([includes], "The answer: 4.")).status, "passed");
  assert.equal((await engine.verify([includes], "The Answer: 4.")).status, "failed");
  assert.equal((await textEqualsVerifier.verify({ criterion, output: "4" })).passed, true);
});

test("every criterion must pass; failed checks retain evidence and reasons", async () => {
  const { engine } = setup();
  const result = await engine.run([
    { ...task, acceptanceCriteria: [criterion, { ...criterion, id: "second", expected: "5" }] },
  ]);
  const first = result.results[0];
  assert.ok(first?.status === "failed" && first.failureKind === "verification");
  assert.deepEqual(
    first.verification.criteria.map((c) => c.status),
    ["passed", "failed"],
  );
  assert.equal(first.verification.criteria[1]?.evidence[0]?.expected, "5");
  assert.equal(first.verification.criteria[1]?.evidence[0]?.actual, "4");
  assert.match(first.error, /second: Output differs/);
});

const malformed: [string, unknown][] = [
  ["null result", null],
  ["undefined result", undefined],
  ["string result", "success"],
  ["array result", []],
  ["truthy passed", { passed: "true", reason: "claimed", evidence }],
  ["missing passed", { reason: "claimed", evidence }],
  ["missing reason", { passed: true, evidence }],
  ["blank reason", { passed: true, reason: " ", evidence }],
  ["missing evidence", { passed: true, reason: "claimed" }],
  ["empty evidence", { passed: true, reason: "claimed", evidence: [] }],
  ["sparse evidence", { passed: true, reason: "claimed", evidence: new Array(1) }],
  ["non-array evidence", { passed: true, reason: "claimed", evidence: {} }],
  ["null evidence entry", { passed: true, reason: "claimed", evidence: [null] }],
  [
    "missing observation",
    { passed: true, reason: "claimed", evidence: [{ description: "comparison", expected: "4" }] },
  ],
  [
    "wrong observation type",
    {
      passed: true,
      reason: "claimed",
      evidence: [{ description: "comparison", expected: "4", actual: 4 }],
    },
  ],
  [
    "blank evidence description",
    {
      passed: true,
      reason: "claimed",
      evidence: [{ description: "", expected: "4", actual: "4" }],
    },
  ],
];
for (const [name, raw] of malformed) {
  test(`rejects malformed verifier response: ${name}`, async () => {
    const { engine, logger, calls } = setup({
      id: "text.equals",
      verify: async () => raw as VerifierResult,
    });
    const result = await engine.run([task, { ...task, id: "downstream", handoffFrom: task.id }]);
    assert.equal(result.status, "failed");
    assert.equal(calls(), 1);
    assert.equal(result.results[1]?.status, "skipped");
    const first = result.results[0];
    assert.ok(first?.status === "failed" && first.failureKind === "verification");
    assert.equal(first.verification.criteria[0]?.status, "error");
    assert.equal(first.verification.criteria[0]?.errorCode, "invalid_result");
    assert.deepEqual(first.verification.criteria[0]?.evidence, []);
    assert.ok(first.error.length > 0);
    assert.ok(
      !logger.events.some((e) => e.type === "task.succeeded" || e.type === "task.verified"),
    );
  });
}

test("verifier exception is a verification failure, not an execution failure", async () => {
  const { engine, calls } = setup({
    id: "text.equals",
    verify: async () => {
      throw new Error("check unavailable");
    },
  });
  const result = await engine.run([task, { ...task, id: "next" }]);
  assert.equal(calls(), 1);
  const first = result.results[0];
  assert.ok(first?.status === "failed" && first.failureKind === "verification");
  assert.equal(first.output, "4");
  assert.equal(first.verification.criteria[0]?.errorCode, "verifier_error");
  assert.equal(first.verification.criteria[0]?.reason, "check unavailable");
  assert.equal(result.results[1]?.status, "skipped");
});

test("a rejected check remains failed even with well-formed supporting evidence", async () => {
  const { engine } = setup({
    id: "text.equals",
    verify: async () => ({
      passed: false,
      reason: "independent check rejected the answer",
      evidence,
    }),
  });
  const result = await engine.run([task]);
  const first = result.results[0];
  assert.ok(first?.status === "failed" && first.failureKind === "verification");
  assert.equal(first.verification.criteria[0]?.status, "failed");
  assert.equal(first.verification.criteria[0]?.reason, "independent check rejected the answer");
  assert.deepEqual(first.verification.criteria[0]?.evidence, evidence);
});

test("errored criteria retain a reason and do not suppress remaining diagnostic checks", async () => {
  const engine = new VerificationEngine([
    {
      id: "broken",
      verify: async () => {
        throw "";
      },
    },
    textEqualsVerifier,
  ]);
  const report = await engine.verify(
    [{ ...criterion, id: "unavailable", verifierId: "broken" }, criterion],
    "4",
  );
  assert.equal(report.status, "failed");
  assert.deepEqual(
    report.criteria.map((c) => c.status),
    ["error", "passed"],
  );
  assert.equal(report.criteria[0]?.reason, "Verifier threw an error");
  assert.equal(report.criteria[1]?.evidence[0]?.actual, "4");
});

test("agent-provided verify and self-reported success cannot bypass independent checks", async () => {
  let selfChecks = 0;
  const { registry, engine } = setup();
  const agent = {
    config: { id: "untrusted-claims", description: "Claims success", model: "mock" },
    execute: async () => "SUCCESS: passed=true, verification=passed",
    verify: async () => {
      selfChecks++;
      return { passed: true, reason: "I said so", evidence };
    },
  };
  registry.register(agent);
  const result = await engine.run([{ ...task, agentId: agent.config.id }]);
  assert.equal(result.status, "failed");
  assert.equal(selfChecks, 0);
  assert.equal("verify" in registry.get(agent.config.id), false);
});

test("invalid criteria anywhere in the plan reject before logging, execution, or verification", async () => {
  let verifierCalls = 0;
  const fixture = setup({
    id: "text.equals",
    verify: async (context) => {
      verifierCalls++;
      return textEqualsVerifier.verify(context);
    },
  });
  const invalid: unknown[] = [
    undefined,
    null,
    [],
    new Array(1),
    [null],
    [criterion, criterion],
    [{ ...criterion, verifierId: "missing" }],
  ];
  for (const key of ["id", "description", "verifierId", "expected"]) {
    invalid.push([{ ...criterion, [key]: "" }], [{ ...criterion, [key]: 4 }]);
  }
  for (const acceptanceCriteria of invalid) {
    await assert.rejects(
      fixture.engine.run([task, { ...task, id: "bad", acceptanceCriteria } as TaskSpec]),
    );
  }
  assert.equal(fixture.calls(), 0);
  assert.equal(verifierCalls, 0);
  assert.equal(fixture.logger.events.length, 0);
});

test("verifier registration validates identity, behavior, and duplicates", () => {
  assert.throws(
    () => new VerificationEngine([textEqualsVerifier, textEqualsVerifier]),
    /Duplicate verifier/,
  );
  assert.throws(() => new VerificationEngine([{ ...textEqualsVerifier, id: "" }]), /non-empty/);
  assert.throws(() => new VerificationEngine([{ id: "broken" } as Verifier]), /implement verify/);
  assert.throws(
    () => new VerificationEngine([null as unknown as Verifier]),
    /Verifier is required/,
  );
});

test("criteria are detached and frozen before execution; agent cannot change its acceptance policy", async () => {
  const original = { ...criterion };
  const mutableTask = { ...task, acceptanceCriteria: [original] };
  const { registry, engine } = setup();
  registry.register({
    config: { id: "mutator", description: "Mutation test", model: "mock" },
    async execute(received) {
      original.expected = "wrong";
      mutableTask.acceptanceCriteria.length = 0;
      assert.ok(Object.isFrozen(received.acceptanceCriteria));
      assert.ok(Object.isFrozen(received.acceptanceCriteria[0]));
      assert.throws(() => {
        (received.acceptanceCriteria[0] as { expected: string }).expected = "wrong";
      }, TypeError);
      return "wrong";
    },
  });
  const result = await engine.run([{ ...mutableTask, agentId: "mutator" }]);
  const first = result.results[0];
  assert.ok(first?.status === "failed" && first.failureKind === "verification");
  assert.equal(first.verification.criteria[0]?.evidence[0]?.expected, "4");
});

test("verification report snapshots evidence so verifier mutations cannot rewrite it", async () => {
  const mutableEvidence = [{ description: "comparison", expected: "4", actual: "4" }];
  const engine = new VerificationEngine([
    {
      id: "text.equals",
      verify: async () => ({ passed: true, reason: "checked", evidence: mutableEvidence }),
    },
  ]);
  const result = await engine.verify([criterion], "4");
  mutableEvidence[0]!.actual = "rewritten";
  assert.equal(result.criteria[0]?.evidence[0]?.actual, "4");
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.criteria[0]?.evidence[0]));
});

test("execution exceptions do not invoke verification", async () => {
  let checks = 0;
  const { registry, logger, verification } = setup({
    id: "text.equals",
    verify: async (context) => {
      checks++;
      return textEqualsVerifier.verify(context);
    },
  });
  registry.register({
    config: { id: "broken", description: "Throws", model: "mock" },
    execute: async () => {
      throw new Error("execution broke");
    },
  } satisfies Agent);
  const result = await new SequentialOrchestrator(registry, logger, verification).run([
    { ...task, agentId: "broken" },
  ]);
  const first = result.results[0];
  assert.ok(first?.status === "failed" && first.failureKind === "execution");
  assert.equal(checks, 0);
  assert.ok(!logger.events.some((e) => e.type === "task.verification_failed"));
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  AgentRegistry,
  JsonLineLogger,
  MemoryLogger,
  MockAgent,
  MockModelAdapter,
  SequentialOrchestrator,
  VerificationEngine,
  textEqualsVerifier,
  textIncludesVerifier,
} from "../src/index.js";
import type { Agent, TaskSpec } from "../src/index.js";

const tasks: TaskSpec[] = [
  {
    id: "a",
    agentId: "writer",
    instruction: "Write",
    input: "hello",
    acceptanceCriteria: [
      {
        id: "draft",
        description: "Exact mock draft",
        verifierId: "text.equals",
        expected: "[mock] Write: hello",
      },
    ],
  },
  {
    id: "b",
    agentId: "reviewer",
    instruction: "Review",
    input: "",
    handoffFrom: "a",
    acceptanceCriteria: [
      {
        id: "handoff",
        description: "Review includes draft",
        verifierId: "text.includes",
        expected: "Handoff: [mock] Write: hello",
      },
    ],
  },
];
const verifier = () => new VerificationEngine([textEqualsVerifier, textIncludesVerifier]);
function setup(overrides: Partial<Agent> = {}) {
  const registry = new AgentRegistry();
  const adapter = new MockModelAdapter();
  const base = new MockAgent({ id: "writer", description: "Writer", model: "mock" }, adapter);
  registry.register({ config: base.config, execute: base.execute.bind(base), ...overrides });
  registry.register(
    new MockAgent({ id: "reviewer", description: "Reviewer", model: "mock" }, adapter),
  );
  const logger = new MemoryLogger();
  return { registry, logger, engine: new SequentialOrchestrator(registry, logger, verifier()) };
}

test("assigns agents, verifies, passes handoff, and collects ordered results", async () => {
  const { engine, logger } = setup();
  const result = await engine.run(tasks);
  assert.equal(result.status, "succeeded");
  assert.deepEqual(
    result.results.map((r) => [r.taskId, r.agentId, r.status]),
    [
      ["a", "writer", "succeeded"],
      ["b", "reviewer", "succeeded"],
    ],
  );
  const [first, second] = result.results;
  assert.ok(first?.status === "succeeded" && second?.status === "succeeded");
  assert.ok(second.output.includes(`Handoff: ${first.output}`));
  assert.deepEqual(
    logger.events.map((e) => e.type),
    [
      "run.started",
      "task.started",
      "task.verified",
      "task.succeeded",
      "task.started",
      "task.handoff",
      "task.verified",
      "task.succeeded",
      "run.finished",
    ],
  );
  assert.ok(
    logger.events.every((e) => e.runId === result.runId && !Number.isNaN(Date.parse(e.timestamp))),
  );
  assert.equal(logger.events.find((e) => e.type === "task.handoff")?.sourceTaskId, "a");
});

test("execution failure stops subsequent execution and records skipped tasks", async () => {
  const { engine, logger } = setup({
    execute: async () => {
      throw new Error("adapter offline");
    },
  });
  const result = await engine.run(tasks);
  assert.equal(result.status, "failed");
  assert.deepEqual(result.results, [
    {
      taskId: "a",
      agentId: "writer",
      status: "failed",
      failureKind: "execution",
      error: "adapter offline",
    },
    { taskId: "b", agentId: "reviewer", status: "skipped", reason: "An earlier task failed" },
  ]);
  assert.equal(logger.events.filter((e) => e.type === "task.started").length, 1);
});

test("incorrect nonempty output fails verification and prevents handoff", async () => {
  const { engine, logger } = setup({ execute: async () => "I succeeded, trust me" });
  const result = await engine.run(tasks);
  assert.equal(result.status, "failed");
  assert.deepEqual(
    result.results.map((r) => r.status),
    ["failed", "skipped"],
  );
  const first = result.results[0];
  assert.ok(first?.status === "failed" && first.failureKind === "verification");
  assert.equal(first.output, "I succeeded, trust me");
  assert.equal(first.verification.criteria[0]?.status, "failed");
  assert.deepEqual(first.verification.criteria[0]?.evidence, [
    {
      description: "Exact text comparison",
      expected: "[mock] Write: hello",
      actual: "I succeeded, trust me",
    },
  ]);
  assert.match(first.error, /draft: Output differs/);
  assert.ok(
    logger.events.some(
      (e) => e.type === "task.verification_failed" && e.failureKind === "verification",
    ),
  );
  assert.ok(
    !logger.events.some((e) =>
      ["task.succeeded", "task.verified", "task.handoff"].includes(e.type),
    ),
  );
});

test("task-specific verification rejects empty output from an adapter", async () => {
  const registry = new AgentRegistry();
  registry.register(
    new MockAgent(
      { id: "writer", description: "Writer", model: "mock" },
      { generate: async () => ({ text: " " }) },
    ),
  );
  const result = await new SequentialOrchestrator(registry, new MemoryLogger(), verifier()).run([
    tasks[0]!,
  ]);
  assert.equal(result.status, "failed");
});

test("invalid complete plans fail before execution or logging", async () => {
  let calls = 0;
  const { engine, logger } = setup({
    execute: async () => {
      calls++;
      return "text";
    },
  });
  const a = tasks[0]!;
  const plans = [
    [],
    new Array(2),
    [a, { ...a }],
    [a, { ...a, id: "c", agentId: "missing" }],
    [{ ...a, id: " " }],
    [{ ...a, instruction: "" }],
    [{ ...a, input: undefined }],
    [{ ...a, handoffFrom: "a" }],
    [{ ...a, handoffFrom: "future" }],
    [null],
  ];
  for (const plan of plans) await assert.rejects(engine.run(plan as readonly TaskSpec[]));
  assert.equal(calls, 0);
  assert.equal(logger.events.length, 0);
});

test("registry rejects duplicate, incomplete, and malformed agents", () => {
  const { registry } = setup();
  const valid = new MockAgent(
    { id: "writer", description: "Writer", model: "mock" },
    new MockModelAdapter(),
  );
  assert.throws(() => registry.register(valid), /Duplicate/);
  for (const key of ["id", "description", "model"]) {
    assert.throws(
      () =>
        registry.register(new MockAgent({ ...valid.config, [key]: "" }, new MockModelAdapter())),
      /non-empty/,
    );
  }
  assert.throws(
    () => registry.register({ config: { id: "x", description: "x", model: "x" } } as Agent),
    /implement execute/,
  );
  assert.throws(() => registry.get("absent"), /Unknown agent/);
});

test("runs keep separate outputs and identifiers", async () => {
  const { engine } = setup();
  const first = await engine.run(tasks);
  const second = await engine.run([
    {
      ...tasks[0]!,
      input: "different",
      acceptanceCriteria: [
        {
          id: "changed",
          description: "Different input",
          verifierId: "text.equals",
          expected: "[mock] Write: different",
        },
      ],
    },
  ]);
  assert.notEqual(first.runId, second.runId);
  assert.equal(second.results.length, 1);
  assert.equal(second.status, "succeeded");
});

test("JSON lines are parseable and omit task content", async () => {
  const { registry } = setup();
  const lines: string[] = [];
  await new SequentialOrchestrator(
    registry,
    new JsonLineLogger((line) => {
      lines.push(line);
    }),
    verifier(),
  ).run(tasks);
  for (const line of lines) {
    assert.ok(line.endsWith("\n"));
    assert.ok(JSON.parse(line).type);
    assert.ok(!line.includes("hello"));
    assert.ok(!line.includes("instruction"));
  }
});

test("logger failure rejects the run and prevents execution", async () => {
  let calls = 0;
  const { registry } = setup({
    execute: async () => {
      calls++;
      return "x";
    },
  });
  const engine = new SequentialOrchestrator(
    registry,
    {
      log() {
        throw new Error("sink failed");
      },
    },
    verifier(),
  );
  await assert.rejects(engine.run(tasks), /sink failed/);
  assert.equal(calls, 0);
});

test("orchestrator awaits execution and verification before starting the next task", async () => {
  const order: string[] = [];
  const registry = new AgentRegistry();
  registry.register({
    config: { id: "ordered", description: "Ordering test", model: "mock" },
    async execute(task) {
      order.push(`start:${task.id}`);
      await new Promise((resolve) => setImmediate(resolve));
      order.push(`end:${task.id}`);
      return task.id;
    },
  });
  const checks = new VerificationEngine([
    {
      id: "ordered",
      async verify(context) {
        await new Promise((resolve) => setImmediate(resolve));
        order.push(`verify:${context.output}`);
        return textEqualsVerifier.verify(context);
      },
    },
  ]);
  const result = await new SequentialOrchestrator(registry, new MemoryLogger(), checks).run(
    tasks.map((t) => ({
      ...t,
      agentId: "ordered",
      acceptanceCriteria: [
        { id: "order", description: "Output is task id", verifierId: "ordered", expected: t.id },
      ],
    })),
  );
  assert.equal(result.status, "succeeded");
  assert.deepEqual(order, ["start:a", "end:a", "verify:a", "start:b", "end:b", "verify:b"]);
});

test("malformed runtime outputs are execution failures", async () => {
  for (const output of [42, null, undefined, { text: "hello", passed: true }]) {
    const { engine } = setup({ execute: async () => output as unknown as string });
    const result = await engine.run(tasks);
    assert.deepEqual(
      result.results.map((r) => r.status),
      ["failed", "skipped"],
    );
    const first = result.results[0];
    assert.ok(first?.status === "failed" && first.failureKind === "execution");
  }
});

test("logger failure after execution is propagated and stops the next agent", async () => {
  let calls = 0;
  const { registry } = setup({
    execute: async () => {
      calls++;
      return "[mock] Write: hello";
    },
  });
  const engine = new SequentialOrchestrator(
    registry,
    {
      log(event) {
        if (event.type === "task.succeeded") throw new Error("sink failed after work");
      },
    },
    verifier(),
  );
  await assert.rejects(engine.run(tasks), /sink failed after work/);
  assert.equal(calls, 1);
});

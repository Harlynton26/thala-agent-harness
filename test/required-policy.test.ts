import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  AgentRegistry,
  LocalExecutionHistory,
  MemoryLogger,
  SequentialOrchestrator,
  VerificationEngine,
  textEqualsVerifier,
} from "../src/index.js";
import type { ExecutionPersistence, OrchestrationPolicy, LogicalOperation } from "../src/index.js";
const operation: LogicalOperation = {
  logicalOperationId: "host/order-29",
  repeatability: "non-repeatable",
};
const criterion = {
  id: "answer",
  description: "Host answer",
  verifierId: "text.equals",
  expected: "29",
  referenceId: "host/29/v1",
};
const task = {
  id: "a",
  agentId: "a",
  instruction: "Return the host answer",
  input: "",
  acceptanceCriteria: [criterion],
};
const policy: OrchestrationPolicy = {
  requireTaskPolicies: true,
  tasks: [{ taskId: "a", acceptanceCriteria: [criterion], operation }],
};
function setup() {
  let calls = 0;
  const registry = new AgentRegistry();
  registry.register({
    config: { id: "a", description: "Offline fixture", model: "fixture" },
    async execute() {
      calls++;
      return "29";
    },
  });
  return {
    registry,
    calls: () => calls,
    engine: (store?: ExecutionPersistence, host = policy) =>
      new SequentialOrchestrator(
        registry,
        new MemoryLogger(),
        new VerificationEngine([textEqualsVerifier]),
        host,
        store,
      ),
  };
}
function directory(t: { after(fn: () => void): void }) {
  const path = mkdtempSync(join(tmpdir(), "thala-required-history-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

test("host-required operation cannot dispatch with omitted persistence", async () => {
  const f = setup();
  await assert.rejects(f.engine().run([task]), /matching durable/);
  assert.equal(f.calls(), 0);
});
for (const changed of [
  { ...operation, logicalOperationId: "other/order" },
  { ...operation, repeatability: "repeatable" as const },
])
  test(`host operation cannot be replaced by ${JSON.stringify(changed)}`, async (t) => {
    const f = setup(),
      history = new LocalExecutionHistory(directory(t));
    await assert.rejects(
      f.engine({ history, operations: { a: changed } }).run([task]),
      /matching durable/,
    );
    assert.equal(f.calls(), 0);
  });
test("host operation requirements are detached and survive constructor input mutation", async (t) => {
  const f = setup(),
    history = new LocalExecutionHistory(directory(t)),
    mutable = structuredClone(policy);
  const engine = f.engine({ history, operations: { a: operation } }, mutable);
  (mutable.tasks[0]!.operation as { logicalOperationId: string }).logicalOperationId = "changed";
  assert.equal((await engine.run([task])).status, "succeeded");
  assert.equal(f.calls(), 1);
});
test("required durable operation blocks restart and concurrent duplication without blocking distinct requests", async (t) => {
  const path = directory(t),
    f = setup();
  const make = (op = operation) =>
    f.engine(
      { history: new LocalExecutionHistory(path), operations: { a: op } },
      { ...policy, tasks: [{ ...policy.tasks[0]!, operation: op }] },
    );
  const results = await Promise.all([make().run([task]), make().run([task])]);
  assert.equal(results.filter((r) => r.status === "succeeded").length, 1);
  assert.equal(f.calls(), 1);
  assert.equal((await make().run([task])).status, "failed");
  assert.equal(f.calls(), 1);
  assert.equal(
    (await make({ ...operation, logicalOperationId: "host/new-request-30" }).run([task])).status,
    "succeeded",
  );
  assert.equal(f.calls(), 2);
});
test("required corrupt or unavailable history cannot silently become an unprotected operation", async (t) => {
  const path = directory(t),
    history = new LocalExecutionHistory(path),
    f = setup();
  const key = createHash("sha256").update(operation.logicalOperationId).digest("hex");
  writeFileSync(join(path, "operations", `${key}.json`), "{");
  assert.equal(
    (await f.engine({ history, operations: { a: operation } }).run([task])).status,
    "failed",
  );
  assert.equal(f.calls(), 0);
  await assert.rejects(
    f
      .engine({
        history: {
          record() {
            throw Error("unavailable");
          },
          reserve() {
            throw Error("unavailable");
          },
        },
        operations: { a: operation },
      })
      .run([task]),
    /storage/,
  );
  assert.equal(f.calls(), 0);
});
test("explicit repeatable requests retain valid repeated execution with required audit history", async (t) => {
  const f = setup(),
    op = { ...operation, repeatability: "repeatable" as const },
    history = new LocalExecutionHistory(directory(t));
  const engine = f.engine(
    { history, operations: { a: op } },
    { ...policy, tasks: [{ ...policy.tasks[0]!, operation: op }] },
  );
  assert.equal((await engine.run([task])).status, "succeeded");
  assert.equal((await engine.run([task])).status, "succeeded");
  assert.equal(f.calls(), 2);
});

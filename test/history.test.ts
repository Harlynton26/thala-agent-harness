import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  mkdirSync,
  renameSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  AgentRegistry,
  LocalExecutionHistory,
  MemoryLogger,
  OperationBlockedError,
  SequentialOrchestrator,
  VerificationEngine,
  textEqualsVerifier,
} from "../src/index.js";
import type {
  ExecutionHistory,
  ExecutionPersistence,
  LogicalOperation,
  TaskSpec,
} from "../src/index.js";
const op: LogicalOperation = {
  logicalOperationId: "offline/order-810/receipt",
  repeatability: "non-repeatable",
};
const task: TaskSpec = {
  id: "receipt",
  agentId: "fixture",
  instruction: "Simulate receipt",
  input: "",
  acceptanceCriteria: [
    {
      id: "exact",
      description: "Known independent response",
      verifierId: "text.equals",
      expected: "RECORDED",
      referenceId: "fixtures/receipt-v1",
    },
  ],
};
const identity = () => ({
  runId: randomUUID(),
  taskExecutionId: randomUUID(),
  attemptId: randomUUID(),
  logicalOperationId: op.logicalOperationId,
});
const fingerprint = "a".repeat(64);
function fixture(history: ExecutionHistory, operation = op, output = "RECORDED") {
  let calls = 0;
  const registry = new AgentRegistry();
  registry.register({
    config: { id: "fixture", description: "Offline fixture", model: "mock" },
    async execute(_task, _handoff, context) {
      calls++;
      assert.ok(context.runId && context.attemptId && context.taskExecutionId);
      return output;
    },
  });
  return {
    engine: new SequentialOrchestrator(
      registry,
      new MemoryLogger(),
      new VerificationEngine([textEqualsVerifier]),
      undefined,
      { history, operations: { receipt: operation } },
    ),
    calls: () => calls,
  };
}
function directory(t: { after(fn: () => void): void }): string {
  const path = mkdtempSync(join(tmpdir(), "thala-history-test-"));
  t.after(() => {
    assert.equal(dirname(resolve(path)), resolve(tmpdir()));
    assert.ok(basename(path).startsWith("thala-history-test-"));
    rmSync(path, { recursive: true, force: true });
  });
  return path;
}
function child(path: string, mode: string) {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["SystemRoot", "WINDIR", "TEMP", "TMP"])
    if (process.env[key]) env[key] = process.env[key];
  const worker = spawn(
    process.execPath,
    [fileURLToPath(new URL("./fixtures/history-worker.js", import.meta.url)), path, mode],
    { env, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe", "ipc"] },
  );
  let stderr = "";
  worker.stderr!.on("data", (chunk) => {
    stderr += String(chunk).slice(0, 4096);
  });
  worker.stdout!.resume();
  const done = once(worker, "exit").then(([code]) => ({ code, stderr }));
  return { worker, done };
}
test("durable results retain criteria, provenance, identities, evidence and explicit run outcome", async (t) => {
  const path = directory(t);
  const history = new LocalExecutionHistory(path);
  const f = fixture(history);
  const result = await f.engine.run([task]);
  assert.equal(result.status, "succeeded");
  const reloaded = new LocalExecutionHistory(path);
  const records = reloaded.readRecords();
  const stored = records.find((item) => item.kind === "task.outcome")!;
  assert.equal(stored.identity.runId, result.runId);
  assert.equal(stored.identity.attemptId, result.results[0]?.attemptId);
  assert.deepEqual(stored.payload, result.results[0]);
  assert.ok(records.some((item) => item.kind === "task.verification"));
  assert.ok(records.some((item) => item.kind === "run.prepared"));
  assert.equal(reloaded.recovery().length, 0);
  assert.equal(reloaded.inspectOperation(op.logicalOperationId).state, "recorded_success");
});
test("same logical action is blocked across restarted engines; explicit new request and repeatable reads succeed", async (t) => {
  const path = directory(t);
  const first = fixture(new LocalExecutionHistory(path));
  await first.engine.run([task]);
  const second = fixture(new LocalExecutionHistory(path));
  const blocked = await second.engine.run([task]);
  assert.equal(blocked.status, "failed");
  assert.equal(second.calls(), 0);
  const another = fixture(new LocalExecutionHistory(path), {
    ...op,
    logicalOperationId: "offline/order-811/receipt",
  });
  const valid = await another.engine.run([task]);
  assert.equal(valid.status, "succeeded");
  assert.notEqual(valid.results[0]?.attemptId, blocked.results[0]?.attemptId);
  assert.notEqual(valid.results[0]?.taskExecutionId, blocked.results[0]?.taskExecutionId);
  const repeatable = fixture(new LocalExecutionHistory(path), {
    logicalOperationId: "offline/catalog/read",
    repeatability: "repeatable",
  });
  await repeatable.engine.run([task]);
  await repeatable.engine.run([task]);
  assert.equal(repeatable.calls(), 2);
});
test(
  "concurrent processes reserve one identified operation without a shell on Windows and POSIX",
  { timeout: 20000 },
  async (t) => {
    const path = directory(t);
    new LocalExecutionHistory(path);
    const a = child(path, "complete"),
      b = child(path, "complete");
    t.after(() => {
      a.worker.kill();
      b.worker.kill();
    });
    const exits = await Promise.all([a.done, b.done]);
    // A reader may encounter an actively-written audit record and fail closed; neither case authorizes dispatch.
    assert.ok(exits.some((item) => item.code === 0));
    assert.equal(
      readFileSync(join(path, "fixture-receipts.txt"), "utf8").trim().split("\n").length,
      1,
    );
  },
);
for (const mode of ["hang", "verify-hang"])
  test(
    `killed process during ${mode} is ambiguous after restart and never automatically repeated`,
    { timeout: 20000 },
    async (t) => {
      const path = directory(t);
      const running = child(path, mode);
      t.after(() => {
        running.worker.kill();
      });
      const message = once(running.worker, "message");
      const [ready] = await message;
      assert.equal(ready, mode === "hang" ? "dispatched" : "verifying");
      running.worker.kill("SIGKILL");
      await running.done;
      const history = new LocalExecutionHistory(path);
      assert.equal(history.recovery()[0]?.state, "interrupted_or_active");
      assert.equal(
        history.inspectOperation(op.logicalOperationId).state,
        "reconciliation_required",
      );
      if (mode === "verify-hang")
        assert.ok(history.readRecords().some((item) => item.kind === "task.candidate"));
      const retry = fixture(history);
      assert.equal((await retry.engine.run([task])).status, "failed");
      assert.equal(retry.calls(), 0);
      history.reconcile(
        op.logicalOperationId,
        "unknown",
        "Fixture cannot establish whether simulated effect settled",
      );
      const afterReview = fixture(history);
      assert.equal((await afterReview.engine.run([task])).status, "failed");
      assert.equal(afterReview.calls(), 0);
      assert.equal(readFileSync(join(path, "fixture-receipts.txt"), "utf8"), "DISPATCHED\n");
    },
  );
test("reservation survives interruption before dispatch; no stale-lock reclamation", (t) => {
  const path = directory(t);
  const history = new LocalExecutionHistory(path);
  history.reserve(identity(), op, fingerprint);
  const next = new LocalExecutionHistory(path);
  assert.equal(next.inspectOperation(op.logicalOperationId).state, "reconciliation_required");
  assert.throws(
    () => next.reserve(identity(), op, fingerprint),
    (error: unknown) =>
      error instanceof OperationBlockedError && error.code === "reconciliation_required",
  );
});
for (const raw of ["", "{", '{"checksum":"invalid","data":"{}"}\n'])
  test(`incomplete/corrupt reservation never becomes a free operation (${raw.length})`, async (t) => {
    const path = directory(t);
    const history = new LocalExecutionHistory(path);
    const name = createHash("sha256").update(op.logicalOperationId).digest("hex");
    writeFileSync(join(path, "operations", `${name}.json`), raw);
    const f = fixture(history);
    assert.equal((await f.engine.run([task])).status, "failed");
    assert.equal(f.calls(), 0);
  });
test("corrupt history and unsupported format fail closed rather than appearing empty", async (t) => {
  const path = directory(t);
  const history = new LocalExecutionHistory(path);
  writeFileSync(join(path, "records", `${randomUUID()}.json`), "{}");
  const f = fixture(history);
  await assert.rejects(f.engine.run([task]), /storage/);
  assert.equal(f.calls(), 0);
  assert.throws(() => history.recovery(), /Corrupt/);
  writeFileSync(join(path, "format.json"), "");
  assert.throws(() => new LocalExecutionHistory(path), /Corrupt/);
});
for (const phase of [
  "run.prepared",
  "task.dispatch",
  "task.candidate",
  "task.verification_started",
  "task.verification",
  "task.outcome",
  "run.outcome",
  "run.closed",
  "reservation",
])
  test(`required storage failure at ${phase} rejects and blocks subsequent dispatch`, async (t) => {
    const local = new LocalExecutionHistory(directory(t));
    let calls = 0;
    const broken: ExecutionHistory = {
      record(kind, id, data) {
        if (kind === phase) throw new Error("Synthetic disk failure");
        local.record(kind, id, data);
      },
      reserve(id, operation, hash) {
        if (phase === "reservation") throw new Error("Synthetic disk failure");
        local.reserve(id, operation, hash);
      },
    };
    const registry = new AgentRegistry();
    registry.register({
      config: { id: "fixture", description: "Offline", model: "mock" },
      async execute() {
        calls++;
        return "RECORDED";
      },
    });
    const engine = new SequentialOrchestrator(
      registry,
      new MemoryLogger(),
      new VerificationEngine([textEqualsVerifier]),
      undefined,
      {
        history: broken,
        operations: {
          receipt: op,
          later: { logicalOperationId: "later/action", repeatability: "non-repeatable" },
        },
      },
    );
    await assert.rejects(
      engine.run([task, { ...task, id: "later", handoffFrom: "receipt" }]),
      /storage/,
    );
    assert.ok(calls <= (["run.outcome", "run.closed"].includes(phase) ? 2 : 1));
    if (["run.prepared", "task.dispatch", "reservation"].includes(phase)) assert.equal(calls, 0);
  });
test("actual filesystem write failure does not bypass required history", async (t) => {
  const path = directory(t);
  const history = new LocalExecutionHistory(path);
  renameSync(join(path, "records"), join(path, "old-records"));
  writeFileSync(join(path, "records"), "not a directory");
  const f = fixture(history);
  await assert.rejects(f.engine.run([task]), /storage/);
  assert.equal(f.calls(), 0);
});
test("credentials are redacted from outputs, evidence, errors and known environment values without changing provenance hashes", async (t) => {
  const path = directory(t);
  const secret = "fixture-sensitive-value-123";
  const history = new LocalExecutionHistory(path, { secrets: [secret] });
  const f = fixture(history, op, `Bearer abcdefghijklmnopqrstuvwxyz ${secret}`);
  const result = await f.engine.run([task]);
  assert.equal(result.status, "failed");
  const records = history.readRecords();
  const raw = JSON.stringify(records);
  assert.ok(!raw.includes(secret));
  assert.ok(!raw.includes("abcdefghijklmnopqrstuvwxyz"));
  assert.ok(raw.includes("[REDACTED]"));
  assert.ok(records.some((item) => item.redacted));
  const stored = records.find((item) => item.kind === "task.verification")!.payload as {
    criteria: { provenance: { candidateSha256: string } }[];
  };
  assert.equal(
    stored.criteria[0]?.provenance.candidateSha256,
    createHash("sha256").update(`Bearer abcdefghijklmnopqrstuvwxyz ${secret}`).digest("hex"),
  );
  const envKey = "THALA_TEST_API_KEY";
  const old = process.env[envKey];
  process.env[envKey] = secret;
  try {
    const automatic = new LocalExecutionHistory(path);
    automatic.record(
      "fixture.env",
      { runId: randomUUID() },
      { output: secret, env: { [envKey]: secret } },
    );
    assert.ok(!JSON.stringify(automatic.readRecords()).includes(secret));
  } finally {
    if (old === undefined) delete process.env[envKey];
    else process.env[envKey] = old;
  }
});
test("oversized records, getters, unsafe paths and invalid repeatability declarations are rejected", async (t) => {
  const path = directory(t);
  const history = new LocalExecutionHistory(path);
  const id = { runId: randomUUID() };
  assert.throws(() => new LocalExecutionHistory("relative/path"), /absolute/);
  assert.throws(
    () => history.record("fixture.big", id, { text: "a".repeat(1_100_000) }),
    /byte limit/,
  );
  let reads = 0;
  assert.throws(
    () =>
      history.record("fixture.getter", id, {
        get data() {
          reads++;
          return "secret";
        },
      }),
    /Unsafe/,
  );
  assert.equal(reads, 0);
  assert.throws(
    () => fixture(history, { logicalOperationId: "../unsafe", repeatability: "non-repeatable" }),
    /Invalid/,
  );
  const registry = new AgentRegistry();
  registry.register({
    config: { id: "fixture", description: "Offline", model: "mock" },
    async execute() {
      throw new Error("Must not dispatch");
    },
  });
  await assert.rejects(
    new SequentialOrchestrator(
      registry,
      new MemoryLogger(),
      new VerificationEngine([textEqualsVerifier]),
      undefined,
      { history, operations: {} },
    ).run([task]),
    /repeatability/,
  );
});
test("cancelled or verification-failed attempts retain reservations and cannot silently retry", async (t) => {
  const path = directory(t);
  const history = new LocalExecutionHistory(path);
  const failed = fixture(history, op, "WRONG");
  assert.equal((await failed.engine.run([task])).status, "failed");
  assert.equal(history.inspectOperation(op.logicalOperationId).state, "reconciliation_required");
  const retry = fixture(history);
  assert.equal((await retry.engine.run([task])).status, "failed");
  assert.equal(retry.calls(), 0);
});
test("Phase 3C.1 before-results are byte pinned independently of regenerated reports", () => {
  for (const [name, expected] of Object.entries({
    "comparison.json": "48ff1015d7ab3c0ca26f6a4149265f36ad96ba9e5946b90df446b86a3f27cf46",
    "original-results.json": "64146abe550512b94d69909eff9071d048b5410fdce52c52351fc186bcd30cbc",
  })) {
    assert.equal(
      createHash("sha256")
        .update(
          readFileSync(new URL(`../../benchmark/baselines/phase-3c1/${name}`, import.meta.url)),
        )
        .digest("hex"),
      expected,
    );
  }
});
test("cancellation after dispatch retains a reservation even when a non-cooperative response arrives late", async (t) => {
  const history = new LocalExecutionHistory(directory(t));
  const registry = new AgentRegistry();
  const aborter = new AbortController();
  let settle!: (value: string) => void;
  let invoked!: () => void;
  const started = new Promise<void>((resolve) => {
    invoked = resolve;
  });
  registry.register({
    config: { id: "fixture", description: "Non-cooperative local promise", model: "mock" },
    async execute() {
      invoked();
      return await new Promise<string>((resolve) => {
        settle = resolve;
      });
    },
  });
  const engine = new SequentialOrchestrator(
    registry,
    new MemoryLogger(),
    new VerificationEngine([textEqualsVerifier]),
    undefined,
    { history, operations: { receipt: op } },
  );
  const pending = engine.run([task], { signal: aborter.signal });
  await started;
  aborter.abort();
  const cancelled = await pending;
  assert.equal(cancelled.status, "cancelled");
  settle("RECORDED");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(history.inspectOperation(op.logicalOperationId).state, "reconciliation_required");
  const retry = fixture(history);
  assert.equal((await retry.engine.run([task])).status, "failed");
  assert.equal(retry.calls(), 0);
});
test("slow required outcome write revokes expired acceptance before downstream execution", async (t) => {
  const local = new LocalExecutionHistory(directory(t));
  let outcomes = 0;
  const slow: ExecutionHistory = {
    reserve: local.reserve.bind(local),
    record(kind, id, data) {
      if (kind === "task.outcome" && outcomes++ === 0) {
        const until = performance.now() + 80;
        while (performance.now() < until) {
          /* intentional synchronous fixture */
        }
      }
      local.record(kind, id, data);
    },
  };
  let calls = 0;
  const registry = new AgentRegistry();
  registry.register({
    config: { id: "fixture", description: "Offline", model: "mock" },
    async execute() {
      calls++;
      return "RECORDED";
    },
  });
  const engine = new SequentialOrchestrator(
    registry,
    new MemoryLogger(),
    new VerificationEngine([textEqualsVerifier]),
    undefined,
    {
      history: slow,
      operations: {
        receipt: op,
        next: { logicalOperationId: "later/action", repeatability: "non-repeatable" },
      },
    },
  );
  const result = await engine.run([
    { ...task, timeoutMs: 60 },
    { ...task, id: "next", handoffFrom: "receipt" },
  ]);
  assert.equal(result.status, "timed_out");
  assert.equal(calls, 1);
  assert.equal(result.results[1]?.status, "skipped");
  assert.ok(local.readRecords().some((item) => item.kind === "task.acceptance_revoked"));
  assert.equal(local.inspectOperation(op.logicalOperationId).state, "reconciliation_required");
});
test("explicit invalid persistence cannot silently disable required controls", (t) => {
  const history = new LocalExecutionHistory(directory(t));
  const registry = new AgentRegistry();
  const verifier = new VerificationEngine([textEqualsVerifier]);
  for (const value of [
    null,
    false,
    { history, operations: {}, enabled: false },
    {
      history,
      operations: {
        get receipt() {
          throw new Error("Getter must not run");
        },
      },
    },
  ]) {
    assert.throws(
      () =>
        new SequentialOrchestrator(
          registry,
          new MemoryLogger(),
          verifier,
          undefined,
          value as unknown as ExecutionPersistence,
        ),
      /Invalid execution persistence/,
    );
  }
});
test("handoff evidence storage failure prevents the receiver from executing or reserving", async (t) => {
  const history = new LocalExecutionHistory(directory(t));
  let calls = 0;
  const broken: ExecutionHistory = {
    reserve: history.reserve.bind(history),
    record(kind, id, data) {
      if (kind === "task.handoff_evidence") throw new Error("Fixture disk failure");
      history.record(kind, id, data);
    },
  };
  const registry = new AgentRegistry();
  registry.register({
    config: { id: "fixture", description: "Offline", model: "mock" },
    async execute() {
      calls++;
      return "RECORDED";
    },
  });
  const engine = new SequentialOrchestrator(
    registry,
    new MemoryLogger(),
    new VerificationEngine([textEqualsVerifier]),
    undefined,
    {
      history: broken,
      operations: {
        receipt: op,
        next: { logicalOperationId: "next/action", repeatability: "non-repeatable" },
      },
    },
  );
  await assert.rejects(
    engine.run([
      task,
      { ...task, id: "next", handoffFrom: "receipt", handoffContract: task.acceptanceCriteria },
    ]),
    /storage/,
  );
  assert.equal(calls, 1);
  assert.equal(readdirSync(join(history.directory, "operations")).length, 1);
});
test("deadline crossing during final run flush cannot return successful completion", async (t) => {
  const history = new LocalExecutionHistory(directory(t));
  const slow: ExecutionHistory = {
    reserve: history.reserve.bind(history),
    record(kind, id, data) {
      if (kind === "run.closed") {
        const until = performance.now() + 250;
        while (performance.now() < until) {
          /* blocking disk fixture */
        }
      }
      history.record(kind, id, data);
    },
  };
  const f = fixture(slow);
  const result = await f.engine.run([task], { timeoutMs: 200 });
  assert.equal(result.status, "timed_out");
  assert.ok(history.readRecords().some((item) => item.kind === "run.acceptance_revoked"));
  assert.equal(history.inspectOperation(op.logicalOperationId).state, "reconciliation_required");
});
for (const method of ["record", "reserve"] as const)
  test(`accidentally asynchronous ${method} implementation cannot bypass the synchronous storage gate`, async (t) => {
    const local = new LocalExecutionHistory(directory(t));
    const invalid: ExecutionHistory = {
      record: local.record.bind(local),
      reserve: local.reserve.bind(local),
      [method]: async () => {
        throw new Error("Synthetic late storage failure");
      },
    };
    const f = fixture(invalid);
    await assert.rejects(f.engine.run([task]), /storage/);
    assert.equal(f.calls(), 0);
    await new Promise((resolve) => setImmediate(resolve));
  });

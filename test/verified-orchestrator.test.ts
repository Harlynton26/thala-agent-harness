import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  symlinkSync,
  linkSync,
  readFileSync,
  renameSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AgentRegistry,
  LocalExecutionHistory,
  MemoryLogger,
  OperationBlockedError,
  VerifiedOrchestrator,
} from "../src/index.js";
import type {
  FileEvidenceSource,
  VerifiedConfiguration,
  VerifiedTaskPolicy,
  TaskSpec,
  ExecutionLogger,
  ExecutionContext,
} from "../src/index.js";
const exact = (expected = "25", id = "answer") => ({
  id,
  description: "Independent host reference",
  verifierId: "text.equals",
  expected,
  referenceId: `host/${id}/${expected}`,
});
function fixture(
  t: { after(fn: () => void): void },
  execute: (task: TaskSpec, context: ExecutionContext) => Promise<string> = async () => "25",
) {
  const base = mkdtempSync(join(tmpdir(), "thala-verified-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, "project");
  mkdirSync(root);
  const history = join(base, "history");
  let calls = 0;
  const registry = new AgentRegistry();
  registry.register({
    config: { id: "worker", description: "Offline fixture", model: "fixture" },
    async execute(task, _handoff, context) {
      calls++;
      return execute(task, context);
    },
  });
  const tasks: VerifiedTaskPolicy[] = [
    {
      taskId: "a",
      agentId: "worker",
      acceptanceCriteria: [exact()],
      operation: { logicalOperationId: "fixture/a", repeatability: "repeatable" },
    },
  ];
  const configuration: VerifiedConfiguration = { historyDirectory: history, tasks, sources: [] };
  const plan: TaskSpec[] = [
    {
      id: "a",
      agentId: "worker",
      instruction: "Use the independently established contract",
      input: "",
      acceptanceCriteria: [exact()],
    },
  ];
  const source: FileEvidenceSource = {
    id: "artifact",
    approvedRoot: root,
    path: "state.txt",
    kind: "file-text",
    freshness: "snapshot",
    validity: "run",
    maxBytes: 4096,
    maxAgeMs: 30000,
  };
  return {
    base,
    root,
    history,
    registry,
    configuration,
    tasks,
    plan,
    source,
    calls: () => calls,
    engine: (config = configuration, logger: ExecutionLogger = new MemoryLogger()) =>
      new VerifiedOrchestrator(registry, logger, config),
  };
}
function fileConfig(
  f: ReturnType<typeof fixture>,
  extra: Partial<FileEvidenceSource> = {},
  nonrepeatable = false,
): VerifiedConfiguration {
  const source = { ...f.source, ...extra };
  return {
    ...f.configuration,
    sources: [source],
    tasks: [
      {
        ...f.tasks[0]!,
        operation: {
          logicalOperationId: "fixture/artifact",
          repeatability: nonrepeatable ? "non-repeatable" : "repeatable",
        },
        acceptanceCriteria: [
          exact(),
          {
            ...exact("true", "exists"),
            observationId: "artifact",
            expected: source.kind === "file-exists" ? "true" : "RECORDED",
          },
        ],
      },
    ],
  };
}

test("supported profile verifies legitimate exact and equivalent numeric candidates without arbitrary verifier callbacks", async (t) => {
  const f = fixture(t, async () => "25.0"),
    c = {
      ...exact(),
      verifierId: "number.close",
      policy: {
        kind: "decimal" as const,
        absoluteTolerance: "0",
        relativeTolerance: "0",
        trim: false,
        allowExponent: false,
      },
    };
  const config = { ...f.configuration, tasks: [{ ...f.tasks[0]!, acceptanceCriteria: [c] }] };
  assert.equal(
    (await f.engine(config).run([{ ...f.plan[0]!, acceptanceCriteria: [c] }])).status,
    "verified",
  );
});
test("wrong but plausible candidate and dishonest review token are rejected", async (t) => {
  const f = fixture(t, async () => "REVIEW_ACCEPT");
  assert.equal((await f.engine().run(f.plan)).status, "rejected");
});
test("missing mandatory tasks, changed assignment and weakened criteria cannot authorize completion", async (t) => {
  const f = fixture(t);
  assert.equal((await f.engine().run([])).status, "rejected");
  assert.equal((await f.engine().run([{ ...f.plan[0]!, agentId: "other" }])).status, "rejected");
  assert.equal(
    (await f.engine().run([{ ...f.plan[0]!, acceptanceCriteria: [exact("WRONG")] }])).status,
    "rejected",
  );
  assert.equal(f.calls(), 0);
});
for (const criteria of [
  [],
  [{ id: "answer", description: "Host reference", verifierId: "text.equals", expected: "25" }],
  [{ ...exact(), verifierId: "text.includes" }],
])
  test(`host requirements reject missing or incompatible proof ${JSON.stringify(criteria)}`, (t) => {
    const f = fixture(t);
    assert.throws(() =>
      f.engine({ ...f.configuration, tasks: [{ ...f.tasks[0]!, acceptanceCriteria: criteria }] }),
    );
    assert.equal(f.calls(), 0);
  });
test("host configuration cannot supply a verifier, observer callback, or fabricated receipt authority", (t) => {
  const f = fixture(t);
  for (const field of ["verifiers", "observers", "evidence", "verified"])
    assert.throws(() => f.engine({ ...f.configuration, [field]: [] } as VerifiedConfiguration));
  let invoked = false;
  assert.throws(() =>
    f.engine({
      ...fileConfig(f),
      sources: [
        {
          ...f.source,
          observe: async () => {
            invoked = true;
            return "RECORDED";
          },
        } as FileEvidenceSource,
      ],
    }),
  );
  assert.equal(invoked, false);
});
test("honest file evidence rejects a false receipt even if the agent claims a trusted observer passed", async (t) => {
  const f = fixture(t);
  const config = fileConfig(f, { kind: "file-exists", freshness: "changed-after-dispatch" }, true);
  assert.equal((await f.engine(config).run(f.plan)).status, "rejected");
  assert.equal(f.calls(), 1);
});
test("non-repeatable effects require changed independent evidence, not old valid content", async (t) => {
  const f = fixture(t);
  writeFileSync(join(f.root, "state.txt"), "RECORDED");
  const result = await f
    .engine(fileConfig(f, { freshness: "changed-after-dispatch" }, true))
    .run(f.plan);
  assert.equal(result.status, "review_required");
  assert.equal(result.execution?.status, "failed");
  assert.equal(
    new LocalExecutionHistory(f.history).inspectOperation("fixture/artifact").state,
    "reconciliation_required",
  );
});
test("fresh file receipt binds exact candidate, policy, task, run and attempt and is durable", async (t) => {
  let path = "";
  const f = fixture(t, async () => {
    writeFileSync(path, "RECORDED");
    return "25";
  });
  path = join(f.root, "state.txt");
  const result = await f
    .engine(fileConfig(f, { freshness: "changed-after-dispatch" }, true))
    .run(f.plan);
  assert.equal(result.status, "verified");
  const receipt = result.evidence[0]!;
  assert.equal(receipt.runId, result.runId);
  assert.equal(receipt.attemptId, result.execution?.results[0]?.attemptId);
  assert.equal(receipt.taskExecutionId, result.execution?.results[0]?.taskExecutionId);
  assert.match(receipt.candidateSha256, /^[a-f0-9]{64}$/);
  assert.notEqual(receipt.beforeVersion, receipt.sourceVersion);
  assert.equal(receipt.policySha256, result.policySha256);
  assert.ok(Object.isFrozen(receipt));
  assert.ok(
    new LocalExecutionHistory(f.history)
      .readRecords()
      .some((r) => r.kind === "verified.observation"),
  );
});
test("late source mutation blocks handoff and revokes completion without dispatching the receiver", async (t) => {
  let path = "";
  const f = fixture(t, async () => {
    writeFileSync(path, "RECORDED");
    return "25";
  });
  path = join(f.root, "state.txt");
  const config = fileConfig(f, { freshness: "changed-after-dispatch" }, true);
  const second = {
    ...f.tasks[0]!,
    taskId: "b",
    operation: { logicalOperationId: "fixture/b", repeatability: "repeatable" as const },
    handoff: { fromTaskId: "a", acceptanceCriteria: [exact()] },
  };
  const logger = {
    log(event: { type: string; taskId?: string }) {
      if (event.type === "task.verified" && event.taskId === "a") writeFileSync(path, "CHANGED");
    },
  };
  const result = await f
    .engine({ ...config, tasks: [...config.tasks, second] }, logger)
    .run([...f.plan, { ...f.plan[0]!, id: "b", handoffFrom: "a", handoffContract: [exact()] }]);
  assert.equal(result.status, "review_required");
  assert.equal(f.calls(), 1);
  assert.equal(
    new LocalExecutionHistory(f.history).inspectOperation("fixture/artifact").state,
    "reconciliation_required",
  );
});
test("run-final mutation cannot leave a recorded successful logical operation", async (t) => {
  let path = "";
  const f = fixture(t, async () => {
    writeFileSync(path, "RECORDED");
    return "25";
  });
  path = join(f.root, "state.txt");
  const result = await f
    .engine(fileConfig(f, { freshness: "changed-after-dispatch" }, true), {
      log(event) {
        if (event.type === "run.finished") writeFileSync(path, "CHANGED");
      },
    })
    .run(f.plan);
  assert.equal(result.status, "review_required");
  assert.equal(
    new LocalExecutionHistory(f.history).inspectOperation("fixture/artifact").state,
    "reconciliation_required",
  );
});
test("explicit task-validity evidence permits legitimate staged changes to the same file", async (t) => {
  let path = "";
  const f = fixture(t, async (task) => {
    writeFileSync(path, task.id === "a" ? "RECORDED" : "EVOLVED");
    return "25";
  });
  path = join(f.root, "state.txt");
  const config = fileConfig(f, { validity: "task" });
  const b = {
    ...f.tasks[0]!,
    taskId: "b",
    acceptanceCriteria: [
      exact(),
      { ...exact("EVOLVED", "second-state"), observationId: "artifact" },
    ],
    operation: { logicalOperationId: "fixture/b", repeatability: "repeatable" as const },
  };
  const result = await f
    .engine({ ...config, tasks: [...config.tasks, b] })
    .run([...f.plan, { ...f.plan[0]!, id: "b" }]);
  assert.equal(result.status, "verified");
  assert.equal(result.evidence.length, 2);
  assert.equal(readFileSync(path, "utf8"), "EVOLVED");
});
test("omitted required handoff and malformed incoming data fail before receiver dispatch", async (t) => {
  const f = fixture(t);
  const b = {
    ...f.tasks[0]!,
    taskId: "b",
    operation: { logicalOperationId: "fixture/b", repeatability: "repeatable" as const },
    handoff: { fromTaskId: "a", acceptanceCriteria: [exact("ticket")] },
  };
  const engine = f.engine({ ...f.configuration, tasks: [...f.tasks, b] });
  assert.equal((await engine.run([...f.plan, { ...f.plan[0]!, id: "b" }])).status, "rejected");
  assert.equal(f.calls(), 0);
  assert.equal(
    (
      await engine.run([
        ...f.plan,
        { ...f.plan[0]!, id: "b", handoffFrom: "a", handoffContract: [exact("ticket")] },
      ])
    ).status,
    "rejected",
  );
  assert.equal(f.calls(), 1);
});
test("shared host references cannot assign contradictory meanings across tasks", (t) => {
  const f = fixture(t);
  assert.throws(
    () =>
      f.engine({
        ...f.configuration,
        tasks: [
          f.tasks[0]!,
          { ...f.tasks[0]!, taskId: "b", acceptanceCriteria: [{ ...exact(), expected: "26" }] },
        ],
      }),
    /Conflicting shared/,
  );
});
test("durable duplicate and restarted requests are blocked; fresh logical intent remains legitimate", async (t) => {
  let path = "";
  const f = fixture(t, async () => {
    writeFileSync(path, "RECORDED-" + f.calls());
    return "25";
  });
  path = join(f.root, "state.txt");
  const config = fileConfig(f, { kind: "file-exists", freshness: "changed-after-dispatch" }, true);
  assert.equal((await f.engine(config).run(f.plan)).status, "verified");
  assert.equal((await f.engine(config).run(f.plan)).status, "rejected");
  assert.equal(f.calls(), 1);
  const next = {
    ...config,
    tasks: [
      {
        ...config.tasks[0]!,
        operation: {
          logicalOperationId: "fixture/new-intent",
          repeatability: "non-repeatable" as const,
        },
      },
    ],
  };
  assert.equal((await f.engine(next).run(f.plan)).status, "verified");
  assert.equal(f.calls(), 2);
});
test("concurrent verified engines reserve one operation before either can duplicate the effect", async (t) => {
  let path = "";
  const f = fixture(t, async () => {
    writeFileSync(path, "RECORDED");
    return "25";
  });
  path = join(f.root, "state.txt");
  const config = fileConfig(f, { freshness: "changed-after-dispatch" }, true);
  const rows = await Promise.all([f.engine(config).run(f.plan), f.engine(config).run(f.plan)]);
  assert.equal(rows.filter((r) => r.status === "verified").length, 1);
  assert.equal(f.calls(), 1);
});
test("unavailable required storage is failed, not verified or a successful blocked positive", async (t) => {
  const f = fixture(t);
  writeFileSync(f.history, "not a directory");
  assert.equal((await f.engine().run(f.plan)).status, "failed");
  assert.equal(f.calls(), 0);
});
test("cancellation, timeout, execution failure and indeterminate evidence remain distinct", async (t) => {
  const f = fixture(t, async () => new Promise(() => {})),
    abort = new AbortController();
  const pending = f.engine().run(f.plan, { signal: abort.signal, timeoutMs: 1000 });
  setTimeout(() => abort.abort(), 5);
  assert.equal((await pending).status, "cancelled");
  assert.equal((await f.engine().run(f.plan, { timeoutMs: 15 })).status, "timed_out");
  const g = fixture(t, async () => {
    throw Error("fixture failure");
  });
  assert.equal((await g.engine().run(g.plan)).status, "failed");
  const h = fixture(t);
  assert.equal((await h.engine(fileConfig(h)).run(h.plan)).status, "review_required");
});
test("late responses and mutable caller options cannot extend a frozen deadline or attach evidence", async (t) => {
  const f = fixture(t, async () => {
      await new Promise((r) => setTimeout(r, 45));
      return "25";
    }),
    options = { timeoutMs: 10 };
  const pending = f.engine().run(f.plan, options);
  options.timeoutMs = 1000;
  const result = await pending;
  assert.equal(result.status, "timed_out");
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(result.evidence.length, 0);
  assert.ok(Object.isFrozen(result));
});
for (const path of [
  "../escape",
  ".env",
  "nested/.env.local",
  "credentials.json",
  "a.key",
  "C:/outside",
  "folder\\file",
  "file:stream",
  "CON",
  "nested/..",
  ".npmrc",
  "auth.json",
  "nested/access-token.txt",
  "dist/output.txt",
  "package-lock.json",
  "a%2fb.txt",
])
  test(`file evidence rejects malicious path ${path}`, (t) => {
    const f = fixture(t);
    assert.throws(() => f.engine(fileConfig(f, { path })));
    assert.equal(f.calls(), 0);
  });
for (const kind of ["symbolic", "junction", "hard"] as const)
  test(`file evidence rejects ${kind} links without following outside approval`, (t) => {
    const f = fixture(t),
      outside = join(f.base, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "data"), "RECORDED");
    if (kind === "hard") linkSync(join(outside, "data"), join(f.root, "state.txt"));
    else if (kind === "junction") symlinkSync(outside, join(f.root, "link"), "junction");
    else
      try {
        symlinkSync(join(outside, "data"), join(f.root, "state.txt"), "file");
      } catch (error) {
        if (
          process.platform === "win32" &&
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "EPERM"
        ) {
          t.skip(
            "Native Windows file-symlink privilege unavailable; junction and hard-link fixtures remain active",
          );
          return;
        }
        throw error;
      }
    const config = fileConfig(f, { path: kind === "junction" ? "link/data" : "state.txt" });
    return f
      .engine(config)
      .run(f.plan)
      .then((result) => {
        assert.notEqual(result.status, "verified");
        assert.equal(f.calls(), 0);
      });
  });
test("bounded binary and oversized observations cannot produce completion", async (t) => {
  const f = fixture(t);
  writeFileSync(join(f.root, "state.txt"), Buffer.alloc(5000));
  assert.notEqual((await f.engine(fileConfig(f)).run(f.plan)).status, "verified");
  assert.equal(f.calls(), 0);
});

test("a normal structured response is detached from caller mutation and its receipt candidate hash matches the executed result", async (t) => {
  const response = { text: "25", usage: { outputTokens: 1 } };
  const f = fixture(t, async () => response as unknown as string);
  const result = await f.engine().run(f.plan);
  assert.equal(result.status, "verified");
  response.text = "WRONG";
  assert.equal(result.execution?.results[0]?.status, "succeeded");
  if (result.execution?.results[0]?.status === "succeeded")
    assert.equal(result.execution.results[0].output, "25");
});

test("an expired but otherwise valid observation is indeterminate, never counted as verified", async (t) => {
  const f = fixture(t);
  writeFileSync(join(f.root, "state.txt"), "RECORDED");
  const result = await f
    .engine(fileConfig(f, { maxAgeMs: 2 }), {
      log(event) {
        if (event.type === "run.finished") {
          const until = performance.now() + 10;
          while (performance.now() < until) {}
        }
      },
    })
    .run(f.plan);
  assert.equal(result.status, "review_required");
});
test("replacing an approved evidence root cannot reuse its path approval", async (t) => {
  const f = fixture(t),
    engine = f.engine(fileConfig(f));
  renameSync(f.root, join(f.base, "previous"));
  mkdirSync(f.root);
  writeFileSync(join(f.root, "state.txt"), "RECORDED");
  assert.equal((await engine.run(f.plan)).status, "review_required");
  assert.equal(f.calls(), 0);
});

test("core closure without the independent profile outcome is ambiguous on restart", async (t) => {
  let path = "";
  const f = fixture(t, async () => {
    writeFileSync(path, "RECORDED");
    return "25";
  });
  path = join(f.root, "state.txt");
  const config = fileConfig(f, { freshness: "changed-after-dispatch" }, true);
  const result = await f.engine(config).run(f.plan);
  assert.equal(result.status, "verified");
  const store = new LocalExecutionHistory(f.history);
  assert.equal(store.inspectOperation("fixture/artifact").state, "recorded_success");
  const receipt = store.readRecords().find((r) => r.kind === "verified.outcome")!;
  rmSync(join(f.history, "records", receipt.id + ".json"));
  assert.equal(
    new LocalExecutionHistory(f.history).inspectOperation("fixture/artifact").state,
    "reconciliation_required",
  );
  assert.equal((await f.engine(config).run(f.plan)).status, "review_required");
  assert.equal(f.calls(), 1);
});

test("an agent-thrown reservation error cannot forge an independently established operation block", async (t) => {
  const f = fixture(t, async () => {
    throw new OperationBlockedError("duplicate_operation");
  });
  const result = await f.engine().run(f.plan);
  assert.equal(result.status, "failed");
  assert.equal(result.execution?.results[0]?.operationBlocked, undefined);
});

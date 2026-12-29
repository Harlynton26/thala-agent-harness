import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { performance } from "node:perf_hooks";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  AgentRegistry,
  JsonLineLogger,
  MemoryLogger,
  MockAgent,
  SequentialOrchestrator,
  VerificationEngine,
  textEqualsVerifier,
} from "../src/index.js";
import type {
  Agent,
  ExecutionLogger,
  RunOptions,
  TaskSpec,
  Verifier,
  VerifierResult,
} from "../src/index.js";

const criterion = {
  id: "answer",
  description: "Exact answer",
  verifierId: "text.equals",
  expected: "4",
};
const task: TaskSpec = {
  id: "first",
  agentId: "worker",
  instruction: "Calculate",
  input: "",
  acceptanceCriteria: [criterion],
};
const plan = [task, { ...task, id: "next", handoffFrom: "first" }];
const passed: VerifierResult = {
  passed: true,
  reason: "Observed exact answer",
  evidence: [{ description: "Comparison", expected: "4", actual: "4" }],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function setup(
  execute: Agent["execute"] = async () => "4",
  check: Verifier = textEqualsVerifier,
  logger?: ExecutionLogger,
) {
  const registry = new AgentRegistry();
  const calls: string[] = [];
  const signals: AbortSignal[] = [];
  registry.register({
    config: { id: "worker", description: "Reliability fixture", model: "mock" },
    async execute(spec, handoff, context) {
      calls.push(spec.id);
      signals.push(context.signal);
      return execute(spec, handoff, context);
    },
  });
  const memory = new MemoryLogger();
  const checks = new VerificationEngine([check]);
  return {
    registry,
    calls,
    signals,
    logger: memory,
    checks,
    engine: new SequentialOrchestrator(registry, logger ?? memory, checks),
  };
}

/** Real promises plus a monotonic virtual clock: races don't depend on machine speed. */
function virtualClock(t: TestContext) {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  return {
    advance(ms: number) {
      now += ms;
      t.mock.timers.tick(ms);
    },
    elapseWithoutTimers(ms: number) {
      now += ms;
    },
  };
}

test("pre-aborted signals and zero budgets stop before any agent or handoff", async () => {
  const caller = new AbortController();
  caller.abort("private caller reason");
  for (const options of [{ signal: caller.signal }, { timeoutMs: 0 }, { taskTimeoutMs: 0 }]) {
    const fixture = setup();
    const result = await fixture.engine.run(plan, options);
    assert.equal(result.status, "signal" in options ? "cancelled" : "timed_out");
    assert.equal(result.results[0]?.status, result.status);
    assert.equal(result.results[1]?.status, "skipped");
    assert.equal(fixture.calls.length, 0);
    assert.ok(
      !fixture.logger.events.some((e) => e.type === "task.handoff" || e.type === "task.succeeded"),
    );
    assert.equal(getEventListeners(caller.signal, "abort").length, 0);
  }
});

test("cooperative cancellation propagates to an agent and cleans harness listeners", async () => {
  const caller = new AbortController();
  const started = deferred<void>();
  let observed = false;
  const fixture = setup(
    async (_task, _handoff, { signal }) =>
      new Promise<string>((_resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => {
            observed = true;
            reject(signal.reason);
          },
          { once: true },
        );
        started.resolve();
      }),
  );
  const running = fixture.engine.run(plan, { signal: caller.signal });
  await started.promise;
  caller.abort();
  const result = await running;
  assert.equal(result.status, "cancelled");
  assert.ok(observed);
  assert.deepEqual(fixture.calls, ["first"]);
  assert.equal(result.results[1]?.status, "skipped");
  assert.equal(getEventListeners(caller.signal, "abort").length, 0);
  assert.equal(getEventListeners(fixture.signals[0]!, "abort").length, 0);
});

test(
  "a real native task deadline releases a hanging non-cooperative agent",
  { timeout: 2000 },
  async () => {
    const fixture = setup(async () => new Promise<string>(() => {}));
    const result = await fixture.engine.run(plan, { taskTimeoutMs: 15 });
    assert.equal(result.status, "timed_out");
    const first = result.results[0];
    assert.ok(first?.status === "timed_out");
    assert.equal(first.scope, "task");
    assert.equal(first.stage, "execution");
    assert.deepEqual(fixture.calls, ["first"]);
    assert.ok(fixture.signals[0]?.aborted);
  },
);

for (const late of ["resolve", "reject"] as const) {
  test(`late agent ${late} cannot rewrite a cancelled run or start a handoff`, async () => {
    const caller = new AbortController();
    const candidate = deferred<string>();
    const started = deferred<void>();
    const fixture = setup(async () => {
      started.resolve();
      return candidate.promise;
    });
    const running = fixture.engine.run(plan, { signal: caller.signal });
    await started.promise;
    caller.abort();
    const result = await running;
    const snapshot = JSON.stringify({ result, events: fixture.logger.events });
    if (late === "resolve") candidate.resolve("4");
    else candidate.reject(new Error("late agent failure"));
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(JSON.stringify({ result, events: fixture.logger.events }), snapshot);
    assert.deepEqual(fixture.calls, ["first"]);
    assert.ok(
      !fixture.logger.events.some((e) => e.type === "task.handoff" || e.type === "task.succeeded"),
    );
  });
}

for (const late of ["resolve", "reject"] as const) {
  test(`late agent ${late} after task expiry cannot publish results into this or another run`, async (t) => {
    const clock = virtualClock(t);
    const candidate = deferred<string>();
    const started = deferred<void>();
    const fixture = setup(async (spec) => {
      if (spec.id === "fresh") return "4";
      started.resolve();
      return candidate.promise;
    });
    const running = fixture.engine.run(plan, { taskTimeoutMs: 10 });
    await started.promise;
    clock.advance(10);
    const expired = await running;
    const fresh = await fixture.engine.run([{ ...task, id: "fresh" }]);
    const snapshot = JSON.stringify({ expired, fresh, events: fixture.logger.events });
    if (late === "resolve") candidate.resolve("4");
    else candidate.reject(new Error("late rejection"));
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(JSON.stringify({ expired, fresh, events: fixture.logger.events }), snapshot);
    assert.equal(expired.status, "timed_out");
    assert.equal(fresh.status, "succeeded");
    assert.deepEqual(fixture.calls, ["first", "fresh"]);
    assert.equal(fixture.logger.events.filter((e) => e.type === "task.handoff").length, 0);
  });
}

test("task expiry wins a late response even when the timer callback has not run", async (t) => {
  const clock = virtualClock(t);
  const fixture = setup(async () => {
    clock.elapseWithoutTimers(20);
    return "4";
  });
  const result = await fixture.engine.run(plan, { taskTimeoutMs: 10 });
  assert.equal(result.status, "timed_out");
  assert.deepEqual(fixture.calls, ["first"]);
  assert.ok(
    !fixture.logger.events.some((e) => e.type === "task.handoff" || e.type === "task.succeeded"),
  );
});

test("run and task deadlines use the earlier budget and retain its scope", async (t) => {
  const clock = virtualClock(t);
  for (const [runMs, taskMs, expectedScope] of [
    [5, 50, "run"],
    [50, 5, "task"],
    [5, 5, "run"],
  ] as const) {
    const started = deferred<void>();
    const fixture = setup(async () => {
      started.resolve();
      return new Promise<string>(() => {});
    });
    const running = fixture.engine.run(plan, { timeoutMs: runMs, taskTimeoutMs: taskMs });
    await started.promise;
    clock.advance(5);
    const result = await running;
    assert.equal(result.status, "timed_out");
    const first = result.results[0];
    assert.ok(first?.status === "timed_out");
    assert.equal(first.scope, expectedScope);
  }
});

test("the run deadline spans tasks while each task has a fresh default budget", async (t) => {
  const clock = virtualClock(t);
  const fixture = setup(async () => {
    clock.elapseWithoutTimers(6);
    return "4";
  });
  const result = await fixture.engine.run(plan, { timeoutMs: 10, taskTimeoutMs: 9 });
  assert.deepEqual(
    result.results.map((r) => r.status),
    ["succeeded", "timed_out"],
  );
  const second = result.results[1];
  assert.ok(second?.status === "timed_out");
  assert.equal(second.scope, "run");
});

test("per-task budgets override the default including immediate expiry", async (t) => {
  const clock = virtualClock(t);
  const fixture = setup(async () => {
    clock.elapseWithoutTimers(6);
    return "4";
  });
  const result = await fixture.engine.run([{ ...task, timeoutMs: 10 }], { taskTimeoutMs: 5 });
  assert.equal(result.status, "succeeded");
  assert.equal(
    (await fixture.engine.run([{ ...task, timeoutMs: 0 }], { taskTimeoutMs: 100 })).status,
    "timed_out",
  );
});

test("one task budget covers execution and verification without resetting", async (t) => {
  const clock = virtualClock(t);
  const fixture = setup(
    async () => {
      clock.elapseWithoutTimers(6);
      return "4";
    },
    {
      id: "text.equals",
      async verify() {
        clock.elapseWithoutTimers(5);
        return passed;
      },
    },
  );
  const result = await fixture.engine.run(plan, { taskTimeoutMs: 10 });
  const first = result.results[0];
  assert.ok(first?.status === "timed_out");
  assert.equal(first.stage, "verification");
  assert.equal(first.scope, "task");
  assert.equal(first.verification?.status, "timed_out");
  assert.ok(
    !fixture.logger.events.some((e) => e.type === "task.verified" || e.type === "task.succeeded"),
  );
});

for (const stop of ["cancel", "task deadline", "run deadline"] as const) {
  test(`${stop} interrupts a hanging verifier and preserves earlier evidence`, async (t) => {
    const clock = virtualClock(t);
    const caller = new AbortController();
    const started = deferred<void>();
    const late = deferred<VerifierResult>();
    let verifierSignal: AbortSignal | undefined;
    let verifierCalls = 0;
    const fixture = setup(async () => "4", {
      id: "text.equals",
      async verify({ criterion, signal }) {
        verifierCalls++;
        if (criterion.id === "answer") return passed;
        verifierSignal = signal;
        started.resolve();
        return late.promise;
      },
    });
    const spec = {
      ...task,
      acceptanceCriteria: [
        criterion,
        { ...criterion, id: "hanging" },
        { ...criterion, id: "never" },
      ],
    };
    const running = fixture.engine.run([spec, plan[1]!], {
      signal: caller.signal,
      ...(stop === "task deadline"
        ? { taskTimeoutMs: 10 }
        : stop === "run deadline"
          ? { timeoutMs: 10 }
          : {}),
    });
    await started.promise;
    if (stop === "cancel") caller.abort();
    else clock.advance(10);
    const result = await running;
    const first = result.results[0];
    assert.ok(first?.status === "cancelled" || first?.status === "timed_out");
    assert.equal(first.stage, "verification");
    assert.equal(first.output, "4");
    assert.deepEqual(
      first.verification?.criteria.map((c) => c.status),
      ["passed", first.status, "skipped"],
    );
    assert.deepEqual(first.verification?.criteria[0]?.evidence, passed.evidence);
    assert.equal(verifierCalls, 2);
    assert.equal(result.results[1]?.status, "skipped");
    assert.ok(verifierSignal?.aborted);
    assert.equal(getEventListeners(verifierSignal!, "abort").length, 0);
    assert.equal(getEventListeners(caller.signal, "abort").length, 0);
    const snapshot = JSON.stringify({ result, events: fixture.logger.events });
    late.resolve(passed);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(JSON.stringify({ result, events: fixture.logger.events }), snapshot);
    assert.ok(
      !fixture.logger.events.some((e) => e.type === "task.handoff" || e.type === "task.succeeded"),
    );
    const event = fixture.logger.events.find(
      (e) => e.type === "task.cancelled" || e.type === "task.timed_out",
    );
    assert.equal(event?.stage, "verification");
  });
}

test("standalone verification supports cancellation and deadlines", async (t) => {
  const clock = virtualClock(t);
  const caller = new AbortController();
  caller.abort();
  const checks = new VerificationEngine([textEqualsVerifier]);
  const cancelled = await checks.verify([criterion], "4", { signal: caller.signal });
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.interruption?.scope, "verification");
  const slow = new VerificationEngine([
    {
      id: "text.equals",
      async verify() {
        clock.elapseWithoutTimers(5);
        return passed;
      },
    },
  ]);
  const timed = await slow.verify([criterion], "4", { timeoutMs: 5 });
  assert.equal(timed.status, "timed_out");
  assert.equal(timed.interruption?.scope, "verification");
});

test("cancellation immediately before an agent response wins the same-turn race", async () => {
  const caller = new AbortController();
  const fixture = setup(async () => {
    caller.abort();
    return "4";
  });
  const result = await fixture.engine.run(plan, { signal: caller.signal });
  assert.equal(result.status, "cancelled");
  assert.ok(!fixture.logger.events.some((e) => e.type === "task.verified"));
});

test("cancellation immediately before a verifier response cannot complete the task", async () => {
  const caller = new AbortController();
  const fixture = setup(async () => "4", {
    id: "text.equals",
    async verify() {
      caller.abort();
      return passed;
    },
  });
  const result = await fixture.engine.run(plan, { signal: caller.signal });
  assert.equal(result.status, "cancelled");
  const first = result.results[0];
  assert.ok(first?.status === "cancelled");
  assert.equal(first.stage, "verification");
  assert.equal(first.verification?.criteria[0]?.status, "cancelled");
  assert.ok(
    !fixture.logger.events.some((e) =>
      ["task.verified", "task.succeeded", "task.handoff"].includes(e.type),
    ),
  );
});

test("cancellation between tasks preserves committed success and prevents the next handoff", async () => {
  const caller = new AbortController();
  const events: string[] = [];
  const fixture = setup(async () => "4", textEqualsVerifier, {
    log(event) {
      events.push(event.type);
      if (event.type === "task.succeeded") caller.abort();
    },
  });
  const result = await fixture.engine.run(plan, { signal: caller.signal });
  assert.equal(result.status, "cancelled");
  assert.deepEqual(
    result.results.map((r) => r.status),
    ["succeeded", "cancelled"],
  );
  assert.deepEqual(fixture.calls, ["first"]);
  assert.ok(!events.includes("task.handoff"));
});

test("the first observed stop is stable across cancellation/deadline races", async (t) => {
  const clock = virtualClock(t);
  for (const cancellationFirst of [true, false]) {
    const caller = new AbortController();
    const started = deferred<void>();
    const fixture = setup(async () => {
      started.resolve();
      return new Promise<string>(() => {});
    });
    const running = fixture.engine.run(plan, { signal: caller.signal, timeoutMs: 10 });
    await started.promise;
    if (cancellationFirst) {
      caller.abort();
      clock.advance(10);
    } else {
      clock.advance(10);
      caller.abort();
    }
    const result = await running;
    assert.equal(result.status, cancellationFirst ? "cancelled" : "timed_out");
  }
});

test("elapsed deadline wins cancellation if delivery of the timer is delayed", async (t) => {
  const clock = virtualClock(t);
  const caller = new AbortController();
  const started = deferred<void>();
  const fixture = setup(async () => {
    started.resolve();
    return new Promise<string>(() => {});
  });
  const running = fixture.engine.run(plan, { signal: caller.signal, timeoutMs: 10 });
  await started.promise;
  clock.elapseWithoutTimers(10);
  caller.abort();
  assert.equal((await running).status, "timed_out");
});

test("earlier cancellation remains terminal when logger work delays creation of a child scope", async (t) => {
  const clock = virtualClock(t);
  const caller = new AbortController();
  const fixture = setup(async () => "4", textEqualsVerifier, {
    log(event) {
      if (event.type === "run.started") {
        caller.abort();
        clock.elapseWithoutTimers(20);
      }
    },
  });
  const result = await fixture.engine.run(plan, { signal: caller.signal, timeoutMs: 10 });
  assert.equal(result.status, "cancelled");
  assert.equal(fixture.calls.length, 0);
});

test("late rejected verifier responses are consumed after cancellation", async () => {
  const caller = new AbortController();
  const started = deferred<void>();
  const candidate = deferred<VerifierResult>();
  const fixture = setup(async () => "4", {
    id: "text.equals",
    async verify() {
      started.resolve();
      return candidate.promise;
    },
  });
  const running = fixture.engine.run(plan, { signal: caller.signal });
  await started.promise;
  caller.abort();
  const result = await running;
  const snapshot = JSON.stringify({ result, events: fixture.logger.events });
  candidate.reject(new Error("late rejected verifier"));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(JSON.stringify({ result, events: fixture.logger.events }), snapshot);
});

test("a native deadline releases a hanging standalone verifier", { timeout: 2000 }, async () => {
  const checks = new VerificationEngine([
    { id: "text.equals", verify: async () => new Promise<VerifierResult>(() => {}) },
  ]);
  const report = await checks.verify([criterion], "4", { timeoutMs: 15 });
  assert.equal(report.status, "timed_out");
  assert.equal(report.interruption?.scope, "verification");
});

test("an AbortError or timeout-shaped agent claim cannot spoof harness interruption", async () => {
  const fixture = setup(async () => {
    throw { status: "timed_out", name: "AbortError" };
  });
  const result = await fixture.engine.run([task]);
  const first = result.results[0];
  assert.ok(first?.status === "failed" && first.failureKind === "execution");
});

test("successful completion clears timers and listeners, and ignores later caller abort", async (t) => {
  const clock = virtualClock(t);
  const caller = new AbortController();
  const verifierSignals: AbortSignal[] = [];
  const fixture = setup(async () => "4", {
    id: "text.equals",
    async verify(context) {
      verifierSignals.push(context.signal!);
      return passed;
    },
  });
  const result = await fixture.engine.run(plan, {
    signal: caller.signal,
    timeoutMs: 100,
    taskTimeoutMs: 50,
  });
  assert.equal(result.status, "succeeded");
  assert.equal(getEventListeners(caller.signal, "abort").length, 0);
  for (const signal of [...fixture.signals, ...verifierSignals])
    assert.equal(getEventListeners(signal, "abort").length, 0);
  clock.advance(1000);
  caller.abort();
  for (const signal of [...fixture.signals, ...verifierSignals])
    assert.equal(signal.aborted, false);
  assert.equal(result.status, "succeeded");
});

test("failure paths and logger exceptions clean up deadlines and abort listeners", async (t) => {
  const clock = virtualClock(t);
  for (const mode of ["execution", "verification", "logger"] as const) {
    const caller = new AbortController();
    const fixture = setup(
      async () => {
        if (mode === "execution") throw new Error("failed");
        return "4";
      },
      { id: "text.equals", verify: async () => ({ ...passed, passed: false }) },
      mode === "logger"
        ? {
            log() {
              throw new Error("sink unavailable");
            },
          }
        : undefined,
    );
    const running = fixture.engine.run(plan, { signal: caller.signal, timeoutMs: 100 });
    if (mode === "logger") await assert.rejects(running, /sink unavailable/);
    else assert.equal((await running).status, "failed");
    assert.equal(getEventListeners(caller.signal, "abort").length, 0);
    clock.advance(100);
    for (const signal of fixture.signals) assert.equal(signal.aborted, false);
  }
});

test("all lifecycle exits release native timeout resources, including the run timer", async () => {
  const timeoutCount = (): number =>
    process.getActiveResourcesInfo().filter((resource) => resource === "Timeout").length;
  for (const mode of ["success", "execution", "verification", "logger", "cancel"] as const) {
    const baseline = timeoutCount();
    const caller = new AbortController();
    const fixture = setup(
      async () => {
        if (mode === "execution") throw new Error("execution failed");
        if (mode === "cancel") caller.abort();
        return "4";
      },
      { id: "text.equals", verify: async () => ({ ...passed, passed: mode !== "verification" }) },
      mode === "logger"
        ? {
            log(event) {
              if (event.type === "task.succeeded") throw new Error("logger failed");
            },
          }
        : undefined,
    );
    const running = fixture.engine.run([task], {
      signal: caller.signal,
      timeoutMs: 60_000,
      taskTimeoutMs: 30_000,
    });
    if (mode === "logger") await assert.rejects(running, /logger failed/);
    else await running;
    assert.equal(timeoutCount(), baseline, mode);
    assert.equal(getEventListeners(caller.signal, "abort").length, 0);
  }
});

test("invalid reliability configurations reject before logging or execution", async () => {
  const fixture = setup();
  const bad = [-1, 0.5, NaN, Infinity, 2_147_483_648, "10", null];
  for (const value of bad) {
    await assert.rejects(fixture.engine.run(plan, { timeoutMs: value } as RunOptions));
    await assert.rejects(fixture.engine.run(plan, { taskTimeoutMs: value } as RunOptions));
    await assert.rejects(fixture.engine.run([{ ...task, timeoutMs: value } as TaskSpec]));
  }
  await assert.rejects(fixture.engine.run(plan, { signal: {} } as RunOptions));
  await assert.rejects(fixture.engine.run(plan, null as unknown as RunOptions));
  assert.equal(fixture.calls.length, 0);
  assert.equal(fixture.logger.events.length, 0);
});

test("abort signal reaches the mock model adapter", async () => {
  const registry = new AgentRegistry();
  let signal: AbortSignal | undefined;
  registry.register(
    new MockAgent(
      { id: "worker", description: "Mock", model: "mock" },
      {
        async generate(request) {
          signal = request.signal;
          return { text: "4" };
        },
      },
    ),
  );
  const engine = new SequentialOrchestrator(
    registry,
    new MemoryLogger(),
    new VerificationEngine([textEqualsVerifier]),
  );
  assert.equal((await engine.run([task])).status, "succeeded");
  assert.ok(signal instanceof AbortSignal);
});

test("interruption logs serialize without caller abort reasons or candidate text", async () => {
  const caller = new AbortController();
  const lines: string[] = [];
  const fixture = setup(
    async () => {
      caller.abort("sensitive reason");
      return "secret candidate";
    },
    textEqualsVerifier,
    new JsonLineLogger((line) => {
      lines.push(line);
    }),
  );
  const result = await fixture.engine.run(plan, { signal: caller.signal });
  assert.equal(result.status, "cancelled");
  const events = lines.map((line) => JSON.parse(line));
  assert.ok(events.every((event) => event.runId === result.runId));
  assert.ok(events.some((event) => event.type === "task.cancelled" && event.stage === "execution"));
  assert.equal(events.at(-1)?.status, "cancelled");
  assert.ok(!lines.join("").includes("sensitive reason"));
  assert.ok(!lines.join("").includes("secret candidate"));
});

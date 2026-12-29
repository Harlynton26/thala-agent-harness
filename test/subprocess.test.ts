import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  AdapterAgent,
  AgentRegistry,
  CliModelAdapter,
  JsonLineLogger,
  SequentialOrchestrator,
  SubprocessExecutor,
  VerificationEngine,
  textEqualsVerifier,
} from "../src/index.js";
import type { ModelResponse, SubprocessConfig } from "../src/index.js";

const fixturePath = fileURLToPath(new URL("./fixtures/cli-fixture.js", import.meta.url));

function directory(t: TestContext): string {
  const root = resolve(process.cwd(), ".state");
  mkdirSync(root, { recursive: true });
  const cwd = mkdtempSync(join(root, "CLI tests with spaces "));
  t.after(() => {
    if (!cwd.startsWith(root + sep)) throw new Error("Unsafe fixture cleanup path");
    rmSync(cwd, { recursive: true, force: true });
  });
  return cwd;
}

function runner(t: TestContext, mode = "success", overrides: Partial<SubprocessConfig> = {}) {
  const cwd = directory(t);
  return {
    cwd,
    executor: new SubprocessExecutor({
      executable: process.execPath,
      prefixArgs: [fixturePath, mode],
      workingDirectory: cwd,
      approvedWorkingDirectories: [cwd],
      ...overrides,
    }),
  };
}

async function waitStarted(cwd: string): Promise<void> {
  const started = performance.now();
  while (!existsSync(join(cwd, "started.json"))) {
    if (performance.now() - started > 3000) throw new Error("Fixture failed to start");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test("native subprocess captures bounded streams, exit status, and duration", async (t) => {
  const { executor } = runner(t);
  const result = await executor.execute({ args: [] });
  assert.equal(result.status, "succeeded");
  assert.equal(result.exitCode, 0);
  assert.equal(result.stdout, "4");
  assert.equal(result.stderr, "fixture diagnostics");
  assert.equal(result.stdoutBytes, 1);
  assert.ok(result.durationMs >= 0);
  assert.ok(Object.isFrozen(result));
  assert.equal(
    result.terminationMode,
    process.platform === "win32" ? "direct-child" : "process-group",
  );
});

test("structured arguments preserve Windows spaces, Unicode, quotes, and shell metacharacters literally", async (t) => {
  const { executor, cwd } = runner(t, "args");
  const args = [
    "a b",
    'a"b',
    "C:\\folder with spaces\\",
    "é 🐬",
    "$(echo injected)",
    "& echo bad > should-not-exist",
    "|",
    ";",
    "%PATH%",
    "--looks-like-a-flag",
  ];
  const result = await executor.execute({ args });
  assert.equal(result.status, "succeeded");
  assert.deepEqual(JSON.parse(result.stdout), args);
  assert.equal(existsSync(join(cwd, "should-not-exist")), false);
});

test("stdin is data, and multibyte output survives chunk boundaries", async (t) => {
  const { executor } = runner(t, "json");
  const input = "literal $(echo bad) & é";
  const result = await executor.execute({ args: [], stdin: JSON.stringify({ input }) });
  assert.equal(JSON.parse(result.stdout).text, input);
  const unicode = await runner(t, "unicode").executor.execute({ args: [] });
  assert.equal(unicode.stdout, "héllo 🐬");
});

test("nonzero exits preserve diagnostics without declaring execution success", async (t) => {
  const { executor } = runner(t, "nonzero");
  const result = await executor.execute({ args: [] });
  assert.equal(result.status, "nonzero_exit");
  assert.equal(result.exitCode, 7);
  assert.equal(result.stderr, "failure diagnostics");
});

test("missing explicit executables return sanitized spawn failure", async (t) => {
  const cwd = directory(t);
  const executor = new SubprocessExecutor({
    executable: join(cwd, "not-installed.exe"),
    workingDirectory: cwd,
    approvedWorkingDirectories: [cwd],
  });
  const result = await executor.execute({ args: [] });
  assert.equal(result.status, "spawn_failed");
  assert.equal(result.errorCode, "ENOENT");
  assert.equal(result.stdout, "");
});

for (const stream of ["stdout", "stderr"] as const) {
  test(`large ${stream} is bounded and terminates the process`, { timeout: 5000 }, async (t) => {
    const { executor } = runner(t, `large-${stream}`, { maxStdoutBytes: 128, maxStderrBytes: 128 });
    const result = await executor.execute({ args: [] });
    assert.equal(result.status, "output_limit");
    assert.ok(result[stream].length <= 128);
    assert.ok(result[`${stream}Truncated`]);
    assert.ok(result[`${stream}Bytes`] > 128);
    assert.equal(result.termination, "confirmed");
  });
}

test("input limits fail before starting a child", async (t) => {
  const { executor, cwd } = runner(t, "hang", { maxInputBytes: 3 });
  const result = await executor.execute({ args: [], stdin: "too large" });
  assert.equal(result.status, "input_limit");
  assert.equal(existsSync(join(cwd, "started.json")), false);
});

test(
  "cancellation terminates a running child and removes abort listeners",
  { timeout: 5000 },
  async (t) => {
    const { executor, cwd } = runner(t, "hang");
    const caller = new AbortController();
    const pending = executor.execute({ args: [], signal: caller.signal });
    await waitStarted(cwd);
    caller.abort("sensitive reason");
    const result = await pending;
    assert.equal(result.status, "cancelled");
    assert.equal(result.termination, "confirmed");
    assert.equal(getEventListeners(caller.signal, "abort").length, 0);
  },
);

test("standalone subprocess deadline terminates a hanging child", { timeout: 5000 }, async (t) => {
  const { executor } = runner(t, "hang");
  const result = await executor.execute({ args: [], timeoutMs: 200 });
  assert.equal(result.status, "timed_out");
  assert.equal(result.termination, "confirmed");
});

test("pre-aborted signals and zero deadlines do not spawn", async (t) => {
  const { executor, cwd } = runner(t, "hang");
  const caller = new AbortController();
  caller.abort();
  assert.equal((await executor.execute({ args: [], signal: caller.signal })).status, "cancelled");
  assert.equal((await executor.execute({ args: [], timeoutMs: 0 })).status, "timed_out");
  assert.equal(existsSync(join(cwd, "started.json")), false);
});

test(
  "late output during shutdown cannot turn cancellation into success",
  { timeout: 5000 },
  async (t) => {
    const { executor, cwd } = runner(t, "late");
    const caller = new AbortController();
    const pending = executor.execute({ args: [], signal: caller.signal });
    await waitStarted(cwd);
    caller.abort();
    const result = await pending;
    assert.equal(result.status, "cancelled");
    assert.equal(result.termination, "confirmed");
  },
);

test("ambient secrets and runtime injection variables are not inherited by default", async (t) => {
  const old = process.env.THALA_TEST_SECRET;
  process.env.THALA_TEST_SECRET = "synthetic-sensitive-marker";
  t.after(() => {
    if (old === undefined) delete process.env.THALA_TEST_SECRET;
    else process.env.THALA_TEST_SECRET = old;
  });
  const { executor } = runner(t, "environment");
  const result = await executor.execute({ args: [] });
  assert.deepEqual(JSON.parse(result.stdout), { secret: null, apiKey: null, nodeOptions: null });
});

test("executable, working directory, arguments, and limits require explicit valid configuration", async (t) => {
  const cwd = directory(t);
  const base = {
    executable: process.execPath,
    workingDirectory: cwd,
    approvedWorkingDirectories: [cwd],
  };
  assert.throws(() => new SubprocessExecutor({ ...base, executable: "node" }), /absolute/);
  for (const extension of [".cmd", ".CMD", ".bat", ".ps1"])
    assert.throws(
      () => new SubprocessExecutor({ ...base, executable: join(cwd, `wrapper${extension}`) }),
      /Shell wrappers/,
    );
  assert.throws(
    () => new SubprocessExecutor({ ...base, approvedWorkingDirectories: [process.cwd()] }),
    /not explicitly approved/,
  );
  for (const value of [0, -1, Infinity, 0.5, 16_777_217])
    assert.throws(() => new SubprocessExecutor({ ...base, maxStdoutBytes: value }), /limits/);
  assert.throws(() => new SubprocessExecutor({ ...base, prefixArgs: ["bad\0argument"] }), /NUL/);
  assert.throws(
    () => new SubprocessExecutor({ ...base, environment: { "INVALID-NAME": "value" } }),
    /environment/,
  );
  const executor = new SubprocessExecutor(base);
  await assert.rejects(executor.execute({ args: ["bad\0argument"] }), /NUL/);
  await assert.rejects(executor.execute({ args: [], timeoutMs: -1 }), /milliseconds/);
});

test("CLI agent still requires independent verification and preserves process metadata", async (t) => {
  const { executor } = runner(t, "json");
  const adapter = new CliModelAdapter(executor, {
    operation: "read-only",
    encode: (request) => ({ args: [], stdin: JSON.stringify({ input: request.input }) }),
    decode: (stdout) => (JSON.parse(stdout) as { text: string }).text,
  });
  const registry = new AgentRegistry();
  registry.register(
    new AdapterAgent({ id: "cli", description: "Local fixture", model: "fixture" }, adapter),
  );
  const lines: string[] = [];
  const engine = new SequentialOrchestrator(
    registry,
    new JsonLineLogger((line) => {
      lines.push(line);
    }),
    new VerificationEngine([textEqualsVerifier]),
  );
  const spec = {
    id: "first",
    agentId: "cli",
    instruction: "Calculate",
    input: "4",
    acceptanceCriteria: [
      { id: "answer", description: "Exact answer", verifierId: "text.equals", expected: "4" },
    ],
  };
  const success = await engine.run([spec]);
  assert.equal(success.status, "succeeded");
  assert.ok(success.results[0]?.execution?.kind === "subprocess");
  assert.equal(success.results[0]?.execution?.exitCode, 0);
  const wrong = await engine.run([{ ...spec, input: "nonempty but incorrect" }]);
  const first = wrong.results[0];
  assert.ok(first?.status === "failed" && first.failureKind === "verification");
  assert.equal(first.execution?.status, "succeeded");
  assert.ok(!lines.join("").includes("nonempty but incorrect"));
});

test("failed CLI diagnostics and explicit secret environment values never enter execution logs", async (t) => {
  const secret = "synthetic-sensitive-marker";
  const { executor } = runner(t, "nonzero", { environment: { THALA_TEST_SECRET: secret } });
  const adapter = new CliModelAdapter(executor, {
    operation: "read-only",
    encode: () => ({ args: [], stdin: "" }),
    decode: (output) => output,
  });
  const registry = new AgentRegistry();
  registry.register(
    new AdapterAgent({ id: "cli", description: "Fixture", model: "fixture" }, adapter),
  );
  const lines: string[] = [];
  const engine = new SequentialOrchestrator(
    registry,
    new JsonLineLogger((line) => {
      lines.push(line);
    }),
    new VerificationEngine([textEqualsVerifier]),
  );
  const result = await engine.run([
    {
      id: "failure",
      agentId: "cli",
      instruction: "Run",
      input: "",
      acceptanceCriteria: [
        { id: "answer", description: "Answer", verifierId: "text.equals", expected: "4" },
      ],
    },
  ]);
  const first = result.results[0];
  assert.ok(first?.status === "failed" && first.failureKind === "execution");
  assert.ok(first.execution?.kind === "subprocess");
  assert.equal(first.execution?.exitCode, 7);
  assert.equal(first.execution?.stderr, secret); // Restricted diagnostic result, never a log field.
  assert.ok(!first.error.includes(secret));
  assert.ok(!lines.join("").includes(secret));
  assert.ok(!lines.join("").includes("THALA_TEST_SECRET"));
});

test(
  "orchestrator cancellation/expiry terminates subprocesses and blocks late handoffs",
  { timeout: 10_000 },
  async (t) => {
    for (const mode of ["cancel", "deadline", "subprocess deadline"] as const) {
      const { executor, cwd } = runner(
        t,
        "hang",
        mode === "subprocess deadline" ? { timeoutMs: 200 } : {},
      );
      const delegate = new CliModelAdapter(executor, {
        operation: "read-only",
        encode: () => ({ args: [], stdin: "" }),
        decode: (output) => output,
      });
      let completion: Promise<ModelResponse> | undefined;
      const registry = new AgentRegistry();
      registry.register(
        new AdapterAgent(
          { id: "cli", description: "Fixture", model: "fixture" },
          {
            generate(request) {
              completion = delegate.generate(request);
              return completion;
            },
          },
        ),
      );
      const lines: string[] = [];
      const engine = new SequentialOrchestrator(
        registry,
        new JsonLineLogger((line) => {
          lines.push(line);
        }),
        new VerificationEngine([textEqualsVerifier]),
      );
      const task = {
        id: "first",
        agentId: "cli",
        instruction: "Run",
        input: "",
        acceptanceCriteria: [
          { id: "answer", description: "Answer", verifierId: "text.equals", expected: "4" },
        ],
      };
      const caller = new AbortController();
      const running = engine.run([task, { ...task, id: "next", handoffFrom: "first" }], {
        signal: caller.signal,
        ...(mode === "deadline" ? { taskTimeoutMs: 300 } : {}),
      });
      if (mode === "cancel") {
        await waitStarted(cwd);
        caller.abort();
      }
      const result = await running;
      assert.equal(result.status, mode === "cancel" ? "cancelled" : "timed_out");
      assert.equal(result.results[1]?.status, "skipped");
      if (mode === "subprocess deadline") {
        const first = result.results[0];
        assert.ok(first?.status === "timed_out" && first.scope === "subprocess");
        assert.equal(first.execution?.status, "timed_out");
      }
      const snapshot = JSON.stringify({ result, lines });
      if (completion) await assert.rejects(completion, /CLI execution failed/);
      assert.equal(JSON.stringify({ result, lines }), snapshot);
      assert.ok(
        !lines.some((line) => line.includes("task.handoff") || line.includes("task.succeeded")),
      );
    }
  },
);

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  AdapterAgent,
  AgentRegistry,
  CodexCliAdapter,
  MemoryLogger,
  SequentialOrchestrator,
  SubprocessExecutor,
  VerificationEngine,
  parseCodexJsonl,
  textEqualsVerifier,
} from "../src/index.js";

function setup(t: TestContext, mode = "success", enabled = true) {
  const root = resolve(process.cwd(), ".state");
  mkdirSync(root, { recursive: true });
  const cwd = mkdtempSync(join(root, "Codex simulated "));
  t.after(() => {
    if (!cwd.startsWith(root + sep)) throw new Error("Unsafe cleanup path");
    rmSync(cwd, { recursive: true, force: true });
  });
  const executor = new SubprocessExecutor({
    executable: process.execPath,
    prefixArgs: [fileURLToPath(new URL("./fixtures/cli-fixture.js", import.meta.url)), "codex"],
    workingDirectory: cwd,
    approvedWorkingDirectories: [cwd],
    environment: { THALA_FIXTURE_MODE: mode },
  });
  return { cwd, executor, adapter: new CodexCliAdapter(executor, { allowProviderCalls: enabled }) };
}

const request = {
  model: "provider-default",
  instruction: "What is 2 + 2?",
  input: "literal $(echo unsafe) --dangerously-bypass-approvals-and-sandbox",
  handoff: undefined,
};

test("Codex is disabled without explicit provider-call authorization", async (t) => {
  const { adapter, cwd } = setup(t, "success", false);
  await assert.rejects(adapter.generate(request), /explicit owner approval/);
  assert.equal(existsSync(join(cwd, "invocation.json")), false);
});

test("metadata probes verify required capabilities without sending a task", async (t) => {
  const { adapter, cwd } = setup(t);
  const capability = await adapter.inspect();
  assert.equal(capability.supported, true);
  assert.equal(capability.version.stdout.trim(), "codex-cli 0.179.0");
  assert.equal(existsSync(join(cwd, "invocation.json")), false);
});

test("simulated Codex receives fixed read-only arguments and the prompt only on stdin", async (t) => {
  const { adapter, cwd } = setup(t);
  const response = await adapter.generate(request);
  assert.equal(response.text, "4");
  assert.ok(response.execution?.kind === "subprocess");
  assert.equal(response.execution?.exitCode, 0);
  const invocation = JSON.parse(readFileSync(join(cwd, "invocation.json"), "utf8")) as {
    args: string[];
    input: string;
  };
  assert.deepEqual(invocation.args, [
    "exec",
    "--sandbox",
    "read-only",
    "--json",
    "--ephemeral",
    "--color",
    "never",
    "--cd",
    cwd,
    "-",
  ]);
  assert.ok(invocation.input.includes(request.input));
  assert.ok(!invocation.args.includes("--dangerously-bypass-approvals-and-sandbox"));
  assert.ok(!invocation.args.includes("--trust"));
  assert.ok(!invocation.args.includes("--ignore-rules"));
  assert.ok(!invocation.args.includes("--ask-for-approval"));
  assert.ok(!invocation.args.some((argument) => argument.includes("$(echo unsafe)")));
});

test("unsupported installed capabilities fail closed before task submission", async (t) => {
  const { adapter, cwd } = setup(t, "unsupported");
  await assert.rejects(adapter.generate(request), /capability check failed/);
  assert.equal(existsSync(join(cwd, "invocation.json")), false);
});

for (const mode of ["malformed", "missing", "failed", "nonzero"]) {
  test(`simulated Codex ${mode} output is an execution failure`, async (t) => {
    const { adapter } = setup(t, mode);
    const registry = new AgentRegistry();
    registry.register(
      new AdapterAgent({ id: "codex", description: "Simulated only", model: "fixture" }, adapter),
    );
    const logger = new MemoryLogger();
    const engine = new SequentialOrchestrator(
      registry,
      logger,
      new VerificationEngine([textEqualsVerifier]),
    );
    const result = await engine.run([
      {
        id: "answer",
        agentId: "codex",
        instruction: request.instruction,
        input: "",
        acceptanceCriteria: [
          { id: "exact", description: "Exact answer", verifierId: "text.equals", expected: "4" },
        ],
      },
    ]);
    const first = result.results[0];
    assert.ok(first?.status === "failed" && first.failureKind === "execution");
    assert.ok(first.execution);
    assert.ok(
      !logger.events.some(
        (event) => event.type === "task.verified" || event.type === "task.succeeded",
      ),
    );
  });
}

test("Codex turn completion and process exit zero cannot bypass independent verification", async (t) => {
  const { adapter } = setup(t, "wrong");
  const registry = new AgentRegistry();
  registry.register(
    new AdapterAgent({ id: "codex", description: "Simulated only", model: "fixture" }, adapter),
  );
  const engine = new SequentialOrchestrator(
    registry,
    new MemoryLogger(),
    new VerificationEngine([textEqualsVerifier]),
  );
  const result = await engine.run([
    {
      id: "answer",
      agentId: "codex",
      instruction: request.instruction,
      input: "",
      acceptanceCriteria: [
        { id: "exact", description: "Exact answer", verifierId: "text.equals", expected: "4" },
      ],
    },
  ]);
  const first = result.results[0];
  assert.ok(first?.status === "failed" && first.failureKind === "verification");
  assert.equal(first.output, "5");
  assert.ok(first.execution?.kind === "subprocess");
  assert.equal(first.execution?.exitCode, 0);
});

test("Codex does not allow injected model flags or option overrides in executable prefixes", (t) => {
  const { executor, cwd } = setup(t);
  assert.throws(
    () => new CodexCliAdapter(executor, { model: "--dangerously-bypass-approvals-and-sandbox" }),
    /Invalid/,
  );
  const unsafe = new SubprocessExecutor({
    executable: process.execPath,
    prefixArgs: ["--eval", "bad"],
    workingDirectory: cwd,
    approvedWorkingDirectories: [cwd],
  });
  assert.throws(() => new CodexCliAdapter(unsafe), /option overrides/);
});

test("Codex JSONL parser rejects malformed, incomplete, failed, and late terminal streams", () => {
  const start = JSON.stringify({ type: "turn.started" });
  const message = JSON.stringify({
    type: "item.completed",
    item: { type: "agent_message", text: "4" },
  });
  const complete = JSON.stringify({ type: "turn.completed" });
  const valid = [start, message, complete].join("\r\n");
  assert.equal(parseCodexJsonl(valid), "4");
  for (const raw of [
    "",
    "plain nonempty text",
    "null",
    "[]",
    "{}",
    '"success"',
    `${start}\n${complete}`,
    `${start}\n${message}`,
    `${valid}\n${complete}`,
    `${valid}\n${message}`,
    `${start}\n{"type":"error"}`,
    `${start}\n{"type":"turn.failed"}`,
    `${start}\n{"type":"item.completed","item":{"type":"agent_message","text":4}}\n${complete}`,
    `${start}\n${start}\n${message}\n${complete}`,
  ]) {
    assert.throws(() => parseCodexJsonl(raw));
  }
});

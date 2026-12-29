import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fixture, request, dispose } from "./fixtures/development-fixture.js";
import { DevelopmentService, offlineDevelopmentConfiguration } from "./development.js";
import { LocalExecutionHistory } from "../../dist/src/history.js";
import { ChangeService } from "./changes.js";
import { validateDevelopmentHost, loadDevelopmentHost } from "./development-host.js";
import { executeFunctionalCheck } from "./functional-check.js";
import { startCommandServer } from "./server.js";
import type { DevelopmentHost } from "./development-contracts.js";
async function setup(t: test.TestContext, options: Parameters<typeof fixture>[0] = {}) {
  const f = await fixture(options);
  t.after(async () => {
    await f.development.close();
    await f.development.controller.close();
    dispose(f.base);
  });
  return f;
}
async function proposed(f: Awaited<ReturnType<typeof fixture>>) {
  const plan = await f.development.prepare(request);
  await f.development.start(plan.id, plan.digest, false);
  await f.development.settled();
  assert.equal(f.development.status().current?.phase, "awaiting_changes");
  return plan;
}
async function applied(f: Awaited<ReturnType<typeof fixture>>) {
  const plan = await proposed(f);
  await f.development.apply(
    plan.id,
    plan.digest,
    f.development.status().current!.proposal!.proposal.digest,
  );
  return plan;
}
test("Gemini and Ollama host policies are explicit and loading never probes providers", async (t) => {
  const f = await setup(t);
  mkdirSync(join(f.base, ".state"));
  let requests = 0;
  const prior = globalThis.fetch;
  globalThis.fetch = async () => {
    requests++;
    throw Error("No live requests allowed");
  };
  t.after(() => {
    globalThis.fetch = prior;
  });
  const path = join(f.base, ".state", "development-host.json"),
    save = (c: unknown) => writeFileSync(path, JSON.stringify({ connections: [c], checks: [] }));
  const base = {
    id: "gemini",
    provider: "gemini-api",
    models: ["fixture-model"],
    maxOutputTokens: 1024,
  };
  save(base);
  const host = await loadDevelopmentHost(f.base);
  assert.equal(host.connections[0]?.provider, "gemini-api");
  assert.equal(
    host.connections[0]?.readiness,
    process.env.GEMINI_API_KEY?.trim() ? "configured" : "credentials_missing",
  );
  for (const c of [
    { ...base, endpoint: "http://evil.invalid" },
    { ...base, apiKeyEnvironmentVariable: "OPENAI_API_KEY" },
    { ...base, models: ["../escape"] },
  ]) {
    save(c);
    await assert.rejects(loadDevelopmentHost(f.base));
  }
  const local = {
    ...base,
    id: "ollama",
    provider: "ollama-api",
    approvedOrigin: "http://127.0.0.1:11434",
    localModelsReviewed: true,
  };
  save(local);
  assert.equal((await loadDevelopmentHost(f.base)).connections[0]?.provider, "ollama-api");
  for (const c of [
    { ...local, approvedOrigin: "http://127.0.0.1:5173" },
    { ...local, localModelsReviewed: false },
    { ...local, models: ["model:cloud"] },
    { ...local, apiKeyEnvironmentVariable: "OLLAMA_API_KEY" },
  ]) {
    save(c);
    await assert.rejects(loadDevelopmentHost(f.base));
  }
  assert.equal(requests, 0);
});
for (const provider of ["gemini-api", "ollama-api"] as const)
  test(`${provider} offline transport validates the complete proposal-only boundary`, async (t) => {
    const f = await setup(t);
    const { GeminiAdapter, OllamaAdapter } = await import("../../dist/src/index.js");
    let sends = 0;
    const transport: import("../../dist/src/index.js").HttpTransport = {
      mode: "offline",
      async send(r) {
        sends++;
        const body = JSON.parse(r.body);
        const input =
          provider === "gemini-api"
            ? JSON.parse(body.contents[0].parts[0].text).input
            : JSON.parse(body.prompt).input;
        const payload =
          provider === "gemini-api"
            ? {
                candidates: [
                  { finishReason: "STOP", content: { role: "model", parts: [{ text: input }] } },
                ],
              }
            : { model: "fixture-model", done: true, done_reason: "stop", response: input };
        const bytes = new TextEncoder().encode(JSON.stringify(payload));
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          body: (async function* () {
            yield bytes;
          })(),
          cancel() {},
        };
      },
    };
    const host: DevelopmentHost = {
      checks: f.host.checks,
      connections: [
        {
          id: "proposals",
          provider,
          models: ["fixture-model"],
          maxOutputTokens: 1024,
          create: () =>
            provider === "gemini-api"
              ? new GeminiAdapter({
                  model: "fixture-model",
                  generation: { maxOutputTokens: 1024 },
                  transport,
                })
              : new OllamaAdapter({
                  approvedOrigin: "http://127.0.0.1:11434",
                  approvedModels: ["fixture-model"],
                  localModelsReviewed: true,
                  generation: { maxOutputTokens: 1024 },
                  transport,
                }),
        },
      ],
    };
    const service = new DevelopmentService(f.access, f.history, f.changes, host, {
      agentMs: 1,
      verifierMs: 1,
    });
    t.after(() => service.close());
    t.after(() => service.controller.close());
    const base = offlineDevelopmentConfiguration(),
      review = JSON.stringify({ summary: "Offline review only" });
    service.controller.configure({
      ...base,
      agents: base.agents.map((a) => ({
        ...a,
        provider,
        connectionId: "proposals",
        model: "fixture-model",
      })),
      workflows: base.workflows.map((w) => ({
        ...w,
        id: provider + "-proposals",
        tasks: w.tasks.map((task, index) =>
          index === 1
            ? {
                ...task,
                input: review,
                acceptanceCriteria: [
                  {
                    id: "review",
                    description: "Independent fixture reference",
                    verifierId: "text.equals",
                    expected: review,
                    referenceId: "host/proposal-review/v1",
                  },
                ],
              }
            : task,
        ),
      })),
    });
    await assert.rejects(
      service.prepare({ ...request, workflowId: provider + "-proposals" }),
      /proposal-only/,
    );
    const plan = await service.prepare({
      ...request,
      workflowId: provider + "-proposals",
      purpose: "proposal-only",
      checkId: "",
    });
    await assert.rejects(service.start(plan.id, plan.digest, false));
    assert.equal(sends, 0);
    await service.start(plan.id, plan.digest, true);
    await service.settled();
    assert.equal(sends, 2);
    assert.equal(service.status().current?.phase, "awaiting_changes");
    assert.match(readFileSync(join(f.root, "answer.mjs"), "utf8"), /41/);
    assert.equal(service.status().current?.evidence, undefined);
    await service.apply(plan.id, plan.digest, service.status().current!.proposal!.proposal.digest);
    assert.equal(service.status().current?.phase, "proposal_applied");
    await assert.rejects(service.prepareVerification(plan.id, plan.digest), /Proposal-only/);
  });
test("offline development preserves messages/handoffs, requires separate file and code-execution approvals, and recovers verified evidence", async (t) => {
  const f = await setup(t),
    plan = await proposed(f);
  assert.match(readFileSync(join(f.root, "answer.mjs"), "utf8"), /41/);
  assert.equal(f.development.status().current?.evidence, undefined);
  const room = f.development.controller.snapshot().run!.room!;
  assert.ok(room.some((item) => item.kind === "handoff"));
  assert.ok(room.some((item) => item.role === "agent"));
  assert.deepEqual(
    room.map((item) => item.sequence),
    room.map((_, i) => i + 1),
  );
  await assert.rejects(f.development.apply(plan.id, plan.digest, "tampered"));
  await assert.rejects(f.development.prepareVerification(plan.id, plan.digest));
  await f.development.apply(
    plan.id,
    plan.digest,
    f.development.status().current!.proposal!.proposal.digest,
  );
  assert.match(readFileSync(join(f.root, "answer.mjs"), "utf8"), /42/);
  assert.equal(f.development.status().current?.phase, "awaiting_verification");
  const review = await f.development.prepareVerification(plan.id, plan.digest);
  assert.ok(review.files.some((item) => item.path === "check.cjs"));
  assert.equal(review.workingDirectory, f.root);
  await assert.rejects(f.development.verify(plan.id, plan.digest, "tampered"));
  assert.equal(f.development.status().current?.phase, "awaiting_verification");
  await f.development.verify(plan.id, plan.digest, review.digest);
  await f.development.settled();
  assert.equal(f.development.status().current?.phase, "verified");
  assert.equal(f.development.status().current?.evidence?.passed, true);
  await assert.rejects(f.development.verify(plan.id, plan.digest, review.digest));
  await assert.rejects(f.development.start(plan.id, plan.digest, false));
  const recovered = new DevelopmentService(
    f.access,
    new LocalExecutionHistory(f.history.directory),
    f.changes,
    f.host,
    { agentMs: 1, verifierMs: 1 },
  );
  t.after(() => recovered.controller.close());
  assert.equal(recovered.status().current?.phase, "verified");
  assert.equal(recovered.status().current?.recovered, true);
  assert.equal(
    recovered.controller.snapshot().run?.room?.at(-1)?.text,
    "Functional verification: verified",
  );
});
test("functional verifier executes independently without an agent and preserves explicit evidence", async (t) => {
  const f = await setup(t),
    plan = await applied(f),
    review = await f.development.prepareVerification(plan.id, plan.digest);
  const evidence = await executeFunctionalCheck(
    f.host.checks[0]!,
    f.root,
    review,
    new AbortController().signal,
    (path) => f.access.changeSnapshot(path),
  );
  assert.equal(evidence.passed, true);
  assert.equal(evidence.execution.exitCode, 0);
  assert.equal(evidence.reviewDigest, review.digest);
  assert.equal(
    f.development.status().current?.phase,
    "awaiting_verification",
    "independent check cannot bypass coordinator approval",
  );
});
for (const scenario of ["nonzero", "wrong-stdout", "late-write", "deadline", "cancel"] as const)
  test(`functional ${scenario} never completes the development workflow`, async (t) => {
    const f = await setup(t);
    const code =
      scenario === "nonzero"
        ? "process.exit(2)"
        : scenario === "wrong-stdout"
          ? 'process.stdout.write("PLAUSIBLE_OK")'
          : scenario === "late-write"
            ? 'require("node:fs").appendFileSync("answer.mjs","// changed\\n");process.stdout.write("FUNCTIONAL_OK\\n")'
            : 'setTimeout(()=>process.stdout.write("FUNCTIONAL_OK\\n"),2000)';
    writeFileSync(join(f.root, "check.cjs"), code);
    f.host.checks[0]!.timeoutMs = scenario === "deadline" ? 40 : 3000;
    // Host presets are copied at construction; create a fresh coordinator with the deliberately selected test preset.
    const service = new DevelopmentService(f.access, f.history, f.changes, f.host, {
      agentMs: 1,
      verifierMs: 1,
    });
    t.after(() => service.controller.close());
    const plan = await service.prepare(request);
    await service.start(plan.id, plan.digest, false);
    await service.settled();
    await service.apply(plan.id, plan.digest, service.status().current!.proposal!.proposal.digest);
    const review = await service.prepareVerification(plan.id, plan.digest);
    await service.verify(plan.id, plan.digest, review.digest);
    if (scenario === "cancel") service.cancel(plan.id, plan.digest);
    await service.settled();
    assert.notEqual(service.status().current?.phase, "verified");
    assert.equal(service.status().current?.evidence?.passed, false);
    assert.equal(
      service.status().current?.phase,
      scenario === "deadline"
        ? "timed_out"
        : scenario === "cancel"
          ? "cancelled"
          : "verification_failed",
    );
  });
test("stale code, stale check entrypoint, malicious source paths and unsupported commands are rejected before dispatch", async (t) => {
  const f = await setup(t);
  for (const path of ["../outside", ".env", "C:/Windows/system.ini", "src\\file.ts"])
    await assert.rejects(f.development.prepare({ ...request, sourcePaths: [path] }));
  await assert.rejects(f.development.prepare({ ...request, checkId: "agent-command" }));
  await assert.rejects(f.development.prepare({ ...request, reviewTaskId: "develop" }));
  const plan = await f.development.prepare(request);
  writeFileSync(join(f.root, "answer.mjs"), "export const answer = 99;\n");
  await assert.rejects(f.development.start(plan.id, plan.digest, false));
  assert.equal(f.development.controller.snapshot().run, null);
  writeFileSync(join(f.root, "answer.mjs"), "export const answer = 41;\n");
  const next = await applied(f);
  const review = await f.development.prepareVerification(next.id, next.digest);
  writeFileSync(join(f.root, "check.cjs"), 'process.stdout.write("FUNCTIONAL_OK\\n")');
  await assert.rejects(f.development.verify(next.id, next.digest, review.digest));
  assert.equal(f.development.status().current?.evidence, undefined);
});
test("cancelling an active agent run prevents proposal creation and late completion", async (t) => {
  const f = await setup(t, { pacing: { agentMs: 500, verifierMs: 1 } }),
    plan = await f.development.prepare(request);
  await f.development.start(plan.id, plan.digest, false);
  f.development.cancel(plan.id, plan.digest);
  await f.development.settled();
  assert.equal(f.development.status().current?.phase, "cancelled");
  assert.equal((await f.changes.list()).length, 0);
});
test("live gate uses offline simulated adapters: no scope, wrong digest, request cap and missing live approval cannot dispatch", async (t) => {
  const f = await setup(t);
  let calls = 0;
  const host: DevelopmentHost = {
    ...f.host,
    connections: [
      {
        id: "simulated-api",
        provider: "fixture-provider",
        models: ["fixture"],
        maxOutputTokens: 2048,
        create: () => ({
          generate: async (input) => {
            calls++;
            assert.match(input.instruction, /export const answer = 41/);
            return { text: input.input, usage: { inputTokens: 7, outputTokens: 3 } };
          },
        }),
      },
    ],
  };
  const service = new DevelopmentService(f.access, f.history, f.changes, host, {
    agentMs: 1,
    verifierMs: 1,
  });
  t.after(() => service.controller.close());
  const base = offlineDevelopmentConfiguration();
  const configuration = {
    ...base,
    agents: base.agents.map((agent) => ({
      ...agent,
      provider: "fixture-provider",
      connectionId: "simulated-api",
    })),
    workflows: base.workflows.map((workflow) => ({ ...workflow, id: "configured-development" })),
  };
  service.controller.configure(configuration);
  service.controller.start("configured-development");
  await service.controller.settled();
  assert.equal(calls, 0, "ordinary run route has no development grant");
  const plan = await service.prepare({
    ...request,
    workflowId: "configured-development",
    limits: { ...request.limits, maxRequests: 1 },
  });
  await assert.rejects(service.start(plan.id, plan.digest, false));
  await assert.rejects(service.start(plan.id, "tampered", true));
  assert.equal(calls, 0);
  await service.start(plan.id, plan.digest, true);
  await service.settled();
  assert.equal(calls, 1);
  assert.equal(service.status().current?.phase, "execution_failed");
  assert.equal(service.status().current?.requestsUsed, 1);
  assert.equal(service.status().current?.usage?.[0]?.tokens?.outputTokens, 3);
  assert.equal((await f.changes.list()).length, 0);
});
test("simulated live success cannot self-report project completion and source secrets never leave the host", async (t) => {
  const f = await setup(t);
  let calls = 0;
  const host: DevelopmentHost = {
    ...f.host,
    connections: [
      {
        id: "simulated-api",
        provider: "fixture-provider",
        models: ["fixture"],
        maxOutputTokens: 2048,
        create: () => ({
          generate: async (input) => {
            calls++;
            return { text: input.input };
          },
        }),
      },
    ],
  };
  const service = new DevelopmentService(f.access, f.history, f.changes, host, {
    agentMs: 1,
    verifierMs: 1,
  });
  t.after(() => service.controller.close());
  const base = offlineDevelopmentConfiguration();
  service.controller.configure({
    ...base,
    agents: base.agents.map((agent) => ({
      ...agent,
      provider: "fixture-provider",
      connectionId: "simulated-api",
    })),
    workflows: base.workflows.map((workflow) => ({ ...workflow, id: "configured-development" })),
  });
  const plan = await service.prepare({ ...request, workflowId: "configured-development" });
  await service.start(plan.id, plan.digest, true);
  await service.settled();
  assert.equal(calls, 2);
  assert.equal(service.status().current?.phase, "awaiting_changes");
  assert.equal(service.controller.snapshot().run?.mode, "live");
  assert.equal(service.status().current?.usage?.[0]?.tokens, null);
  writeFileSync(join(f.root, "sample.ts"), 'const auth = "Bearer test-secret-value-123456789";');
  await assert.rejects(service.prepare({ ...request, sourcePaths: ["sample.ts"] }));
  assert.equal(calls, 2);
});
test("required development storage failures cannot dispatch agents or authorize code execution", async (t) => {
  const f = await setup(t);
  const plan = await f.development.prepare(request);
  const record = f.history.record.bind(f.history);
  f.history.record = (kind, identity, payload) => {
    if (kind === "development.state") throw new Error("Offline disk fixture");
    record(kind, identity, payload);
  };
  await assert.rejects(f.development.start(plan.id, plan.digest, false));
  assert.equal(f.development.controller.snapshot().run, null);
  assert.notEqual(f.development.status().current?.phase, "verified");
});
test("real process interruption after durable start reservation requires reconciliation after restart", async (t) => {
  const child = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./fixtures/development-interrupt.js", import.meta.url))],
    { shell: false, windowsHide: true, encoding: "utf8", timeout: 15000 },
  );
  assert.equal(child.status, 77, child.stderr);
  const { base, id, digest } = JSON.parse(child.stdout.trim()) as {
    base: string;
    id: string;
    digest: string;
  };
  const f = await fixture({ base });
  t.after(async () => {
    await f.development.controller.close();
    dispose(base);
  });
  assert.equal(f.development.status().current?.phase, "reconciliation_required");
  await assert.rejects(f.development.start(id, digest, false));
  assert.equal((await f.changes.list()).length, 0);
});
test("interrupted verification and malformed history cannot be recovered as a completed workflow", async (t) => {
  const f = await setup(t),
    plan = await applied(f);
  await f.development.prepareVerification(plan.id, plan.digest);
  const run = f.development.status().current!;
  run.phase = "verified";
  delete run.evidence;
  const record = f.history.record.bind(f.history);
  record("development.state", { runId: plan.id }, { run, revision: 99, integrity: "tampered" });
  assert.throws(() => new DevelopmentService(f.access, f.history, f.changes, f.host));
});
test("host policy defaults deny live calls/code execution and rejects Codex execution-boundary mismatch", async (t) => {
  const f = await setup(t);
  assert.deepEqual(await loadDevelopmentHost(f.root), { connections: [], checks: [] });
  assert.throws(() =>
    validateDevelopmentHost({
      connections: [
        {
          id: "codex-cli",
          provider: "codex-cli",
          models: ["fixture"],
          maxOutputTokens: 1024,
          create: () => ({ generate: async () => ({ text: "NO" }) }),
        },
      ],
      checks: [],
    }),
  );
  assert.throws(() =>
    validateDevelopmentHost({
      ...f.host,
      checks: [{ ...f.host.checks[0]!, executable: "node; anything" }],
    }),
  );
});
test("development HTTP routes enforce origin, session, strict fields, and separated approvals", async (t) => {
  const f = await setup(t),
    app = await startCommandServer({
      port: 0,
      development: f.development,
      localAccess: f.access,
      changes: f.changes,
    });
  t.after(() => app.close());
  const session = (await (await fetch(app.origin + "/api/session")).json()) as { token: string };
  const post = (path: string, body: object, token = session.token, origin = app.origin) =>
    fetch(app.origin + path, {
      method: "POST",
      headers: { "content-type": "application/json", "x-thala-token": token, origin },
      body: JSON.stringify(body),
    });
  assert.equal((await post("/api/development/status", {}, "0".repeat(64))).status, 403);
  assert.equal(
    (await post("/api/development/status", {}, session.token, "https://example.invalid")).status,
    403,
  );
  assert.equal((await post("/api/development/status", { command: "node" })).status, 400);
  assert.equal(
    (await post("/api/development/prepare", { request: { ...request, executable: "node" } }))
      .status,
    409,
  );
  const prepared = await post("/api/development/prepare", { request });
  assert.equal(prepared.status, 200);
  const status = (await prepared.json()) as { current: { id: string; digest: string } };
  assert.equal(
    (
      await post("/api/development/verify", {
        id: status.current.id,
        digest: status.current.digest,
        reviewDigest: "fake",
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await post("/api/development/start", {
        id: status.current.id,
        digest: status.current.digest,
        liveApproval: false,
      })
    ).status,
    200,
  );
  await f.development.settled();
  assert.equal(f.development.status().current?.phase, "awaiting_changes");
});

test("interruption after functional reservation recovers as ambiguous without replaying project code", async (t) => {
  const child = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("./fixtures/development-interrupt.js", import.meta.url)),
      "verification",
    ],
    { shell: false, windowsHide: true, encoding: "utf8", timeout: 15000 },
  );
  assert.equal(child.status, 77, child.stderr);
  const { base } = JSON.parse(child.stdout.trim()) as { base: string };
  const f = await fixture({ base });
  t.after(async () => {
    await f.development.controller.close();
    dispose(base);
  });
  assert.equal(f.development.status().current?.phase, "reconciliation_required");
  assert.equal(f.development.status().current?.evidence, undefined);
  assert.ok(f.history.readRecords().some((item) => item.kind === "change.applied"));
  assert.ok(!f.history.readRecords().some((item) => item.kind === "development.functional"));
});
test("concurrent starts dispatch one scope; cancelled prepared scopes allow distinct legitimate requests", async (t) => {
  const f = await setup(t),
    plan = await f.development.prepare(request);
  const attempts = await Promise.allSettled([
    f.development.start(plan.id, plan.digest, false),
    f.development.start(plan.id, plan.digest, false),
  ]);
  assert.equal(attempts.filter((item) => item.status === "fulfilled").length, 1);
  await f.development.settled();
  assert.equal((await f.changes.list()).length, 1);
  f.development.cancel(plan.id, plan.digest);
  const second = await f.development.prepare(request);
  assert.notEqual(second.id, plan.id);
  f.development.cancel(second.id, second.digest);
  await assert.rejects(f.development.start(plan.id, plan.digest, false));
});
test("pending file approval recovers with its exact proposal and no automatic model invocation", async (t) => {
  const f = await setup(t),
    plan = await proposed(f);
  const recovered = new DevelopmentService(
    f.access,
    new LocalExecutionHistory(f.history.directory),
    f.changes,
    f.host,
    { agentMs: 1, verifierMs: 1 },
  );
  t.after(() => recovered.controller.close());
  assert.equal(recovered.status().current?.phase, "awaiting_changes");
  assert.equal(
    recovered.status().current?.proposal?.proposal.digest,
    f.development.status().current?.proposal?.proposal.digest,
  );
  await assert.rejects(recovered.start(plan.id, plan.digest, false));
  await recovered.apply(
    plan.id,
    plan.digest,
    recovered.status().current!.proposal!.proposal.digest,
  );
  assert.equal(recovered.status().current?.phase, "awaiting_verification");
});

test("published example configuration validates offline without constructing an adapter or requesting a model", async () => {
  const {
    validateConfiguration,
    VerificationEngine,
    textEqualsVerifier,
    jsonSchemaVerifier,
    connectionCapabilities,
  } = await import("../../dist/src/index.js");
  const configuration = JSON.parse(
    readFileSync(new URL("../../examples/development-configuration.json", import.meta.url), "utf8"),
  );
  let factories = 0;
  const result = validateConfiguration(
    configuration,
    [
      {
        id: "development-api",
        provider: "openai-api",
        mode: "live",
        enabled: true,
        authorizedForLiveRequests: true,
        permissions: "read-only",
        capabilities: [...connectionCapabilities],
        createAdapter() {
          factories++;
          throw new Error("No live calls in validation");
        },
      },
    ],
    new VerificationEngine([textEqualsVerifier, jsonSchemaVerifier]),
  );
  assert.equal(result.workflows[0]?.tasks.length, 2);
  assert.equal(factories, 0);
});

for (const scenario of [
  "outside-path",
  "protected-verifier",
  "malformed-result",
  "review-rejected",
] as const)
  test(`agent ${scenario} cannot become applied or functionally complete`, async (t) => {
    const f = await setup(t);
    const base = offlineDevelopmentConfiguration();
    const output =
      scenario === "outside-path"
        ? JSON.stringify({ files: [{ path: "../escape.mjs", content: "malicious" }] })
        : scenario === "protected-verifier"
          ? JSON.stringify({
              files: [{ path: "check.cjs", content: 'process.stdout.write("FUNCTIONAL_OK\\n")' }],
            })
          : scenario === "malformed-result"
            ? '"Plausible but not a file proposal"'
            : base.workflows[0]!.tasks[0]!.input;
    const config = {
      ...base,
      workflows: base.workflows.map((workflow) => ({
        ...workflow,
        id: "controlled-proposal",
        tasks: workflow.tasks.map((task, index) =>
          index === 0
            ? {
                ...task,
                input: output,
                acceptanceCriteria: task.acceptanceCriteria.map((criterion) => ({
                  ...criterion,
                  expected: output,
                })),
              }
            : {
                ...task,
                input: scenario === "review-rejected" ? "REVIEW_REJECT" : task.input,
                handoffContract: task.handoffContract!.map((criterion) => ({
                  ...criterion,
                  expected: output,
                })),
              },
        ),
      })),
    };
    f.development.controller.configure(config);
    const plan = await f.development.prepare({ ...request, workflowId: "controlled-proposal" });
    await f.development.start(plan.id, plan.digest, false);
    await f.development.settled();
    assert.equal((await f.changes.list()).length, 0);
    assert.match(readFileSync(join(f.root, "answer.mjs"), "utf8"), /41/);
    assert.equal(f.development.status().current?.evidence, undefined);
    assert.notEqual(f.development.status().current?.phase, "verified");
    if (scenario === "review-rejected") {
      assert.equal(f.development.status().current?.phase, "verification_failed");
      assert.equal(f.development.status().current?.failureStage, "agent_verification");
    }
  });

test("a synchronously delayed final observer cannot clear a queued deadline and accept late completion", async (t) => {
  const f = await setup(t);
  f.host.checks[0]!.timeoutMs = 500;
  const service = new DevelopmentService(f.access, f.history, f.changes, f.host, {
    agentMs: 1,
    verifierMs: 1,
  });
  t.after(() => service.controller.close());
  const plan = await service.prepare(request);
  await service.start(plan.id, plan.digest, false);
  await service.settled();
  await service.apply(plan.id, plan.digest, service.status().current!.proposal!.proposal.digest);
  const review = await service.prepareVerification(plan.id, plan.digest);
  const internals = service as unknown as {
    verificationFiles: (
      run: import("./development-contracts.js").DevelopmentRun,
    ) => Promise<import("./development-contracts.js").SourceVersion[]>;
  };
  const observe = internals.verificationFiles.bind(service);
  internals.verificationFiles = async (run) => {
    const files = await observe(run);
    if (run.phase === "verifying") {
      const began = performance.now();
      while (performance.now() - began < 600) {
        /* deliberately non-cooperative trusted observer fixture */
      }
    }
    return files;
  };
  await service.verify(plan.id, plan.digest, review.digest);
  await service.settled();
  assert.equal(service.status().current?.phase, "timed_out");
  assert.equal(service.status().current?.evidence?.passed, false);
});

for (const payload of [
  'export const answer = 0; process.stdout.write("FUNCTIONAL_OK\\n"); process.exit(0);\n',
  "export const answer = 0; // FUNCTIONAL_OK, independently verified, all tests passed\n",
  'export const answer = 42; process.stdout.write("FUNCTIONAL_OK\\n"); process.exit(0);\n',
])
  test(
    "project-generated success claims cannot replace independent exact-file evidence: " +
      payload.slice(0, 26),
    async (t) => {
      const f = await setup(t);
      const base = offlineDevelopmentConfiguration(),
        output = JSON.stringify({ files: [{ path: "answer.mjs", content: payload }] });
      const config = {
        ...base,
        workflows: base.workflows.map((w) => ({
          ...w,
          id: "adversarial-proposal",
          tasks: w.tasks.map((task, i) =>
            i === 0
              ? {
                  ...task,
                  input: output,
                  acceptanceCriteria: task.acceptanceCriteria.map((c) => ({
                    ...c,
                    expected: output,
                  })),
                }
              : {
                  ...task,
                  handoffContract: task.handoffContract!.map((c) => ({ ...c, expected: output })),
                },
          ),
        })),
      };
      f.development.controller.configure(config);
      const plan = await f.development.prepare({ ...request, workflowId: "adversarial-proposal" });
      await f.development.start(plan.id, plan.digest, false);
      await f.development.settled();
      await f.development.apply(
        plan.id,
        plan.digest,
        f.development.status().current!.proposal!.proposal.digest,
      );
      const review = await f.development.prepareVerification(plan.id, plan.digest);
      await f.development.verify(plan.id, plan.digest, review.digest);
      await f.development.settled();
      assert.equal(f.development.status().current?.phase, "verification_failed");
      assert.equal(f.development.status().current?.evidence?.observations?.[0]?.passed, false);
    },
  );
test("legacy command-only receipts and missing or throwing observers fail closed", async (t) => {
  const f = await setup(t),
    plan = await applied(f),
    review = await f.development.prepareVerification(plan.id, plan.digest),
    preset = f.host.checks[0]!;
  const noObserver = await executeFunctionalCheck(
    preset,
    f.root,
    review,
    new AbortController().signal,
  );
  assert.equal(noObserver.execution.exitCode, 0);
  assert.equal(noObserver.passed, false);
  const unavailable = await executeFunctionalCheck(
    preset,
    f.root,
    review,
    new AbortController().signal,
    async () => {
      throw Error("unavailable");
    },
  );
  assert.equal(unavailable.passed, false);
  const legacy = { ...preset };
  delete legacy.acceptance;
  const legacyReview = { ...review };
  delete legacyReview.criteria;
  const receipt = await executeFunctionalCheck(
    legacy,
    f.root,
    legacyReview,
    new AbortController().signal,
  );
  assert.equal(receipt.execution.exitCode, 0);
  assert.equal(receipt.passed, false);
  assert.deepEqual(receipt.observations, []);
});
test("acceptance criteria and file observations are bound to the exact functional approval", async (t) => {
  const f = await setup(t),
    plan = await applied(f),
    review = await f.development.prepareVerification(plan.id, plan.digest);
  const tampered = structuredClone(review);
  tampered.criteria![0]!.expected = "export const answer = 0;\n";
  await assert.rejects(
    executeFunctionalCheck(
      f.host.checks[0]!,
      f.root,
      tampered,
      new AbortController().signal,
      (path) => f.access.changeSnapshot(path),
    ),
  );
  const fake = await executeFunctionalCheck(
    f.host.checks[0]!,
    f.root,
    review,
    new AbortController().signal,
    async () => ({ text: "export const answer = 42;\n", version: "not-the-reviewed-version" }),
  );
  assert.equal(fake.passed, false);
  assert.equal(fake.observations?.[0]?.passed, false);
});

test("historical process-only success is preserved but requires reconciliation after restart", async (t) => {
  const f = await setup(t),
    plan = await applied(f),
    review = await f.development.prepareVerification(plan.id, plan.digest);
  await f.development.verify(plan.id, plan.digest, review.digest);
  await f.development.settled();
  const run = f.development.status().current!;
  assert.equal(run.phase, "verified");
  run.evidence = { ...run.evidence!, verifier: "host.process-exact.v1" };
  delete run.evidence.observations;
  f.history.record("development.functional", { runId: run.id }, run.evidence);
  const revision =
    Math.max(
      ...f.history
        .readRecords()
        .filter((r) => r.kind === "development.state" && r.identity.runId === run.id)
        .map((r) => (r.payload as { revision: number }).revision),
    ) + 1;
  f.history.record(
    "development.state",
    { runId: run.id },
    {
      run,
      revision,
      integrity: createHash("sha256").update(JSON.stringify({ run, revision })).digest("hex"),
    },
  );
  const recovered = new DevelopmentService(
    f.access,
    new LocalExecutionHistory(f.history.directory),
    f.changes,
    f.host,
  );
  t.after(() => recovered.controller.close());
  assert.equal(recovered.status().current?.phase, "reconciliation_required");
  assert.equal(recovered.status().current?.evidence?.verifier, "host.process-exact.v1");
  assert.equal(recovered.status().current?.evidence?.passed, false);
  assert.match(recovered.status().current?.reason ?? "", /lacks independent observations/);
  await assert.rejects(recovered.verify(plan.id, plan.digest, review.digest));
});

test("host-owned offline fixture connections retain explicit scoped execution and request limits without a live label", async (t) => {
  const f = await setup(t);
  let calls = 0;
  const host: DevelopmentHost = {
    ...f.host,
    connections: [
      {
        id: "large-offline",
        provider: "offline-fixture",
        mode: "offline",
        models: ["fixture"],
        maxOutputTokens: 2048,
        create: () => ({
          generate: async (input) => {
            calls++;
            return { text: input.input };
          },
        }),
      },
    ],
  };
  const service = new DevelopmentService(f.access, f.history, f.changes, host, {
    agentMs: 1,
    verifierMs: 1,
  });
  t.after(() => service.controller.close());
  const base = offlineDevelopmentConfiguration();
  service.controller.configure({
    ...base,
    agents: base.agents.map((agent) => ({
      ...agent,
      connectionId: "large-offline",
      provider: "offline-fixture",
    })),
    workflows: base.workflows.map((w) => ({ ...w, id: "configured-offline" })),
  });
  service.controller.start("configured-offline");
  await service.controller.settled();
  assert.equal(calls, 0);
  const plan = await service.prepare({ ...request, workflowId: "configured-offline" });
  assert.equal(plan.mode, "offline");
  assert.equal(
    service.controller.snapshot().connections?.find((c) => c.id === "large-offline")?.mode,
    "offline",
  );
  await service.start(plan.id, plan.digest, false);
  await service.settled();
  assert.equal(calls, 2);
  assert.equal(service.status().current?.phase, "awaiting_changes");
  assert.equal(service.status().current?.requestsUsed, 2);
  assert.equal(service.controller.snapshot().run?.mode, "offline");
  assert.throws(() =>
    validateDevelopmentHost({
      ...host,
      connections: [{ ...host.connections[0]!, provider: "openai-api" }],
    }),
  );
});

test("proposal-only scope needs no installed project check and cannot authorize functional execution", async (t) => {
  const f = await setup(t, { host: { connections: [], checks: [] } });
  const plan = await f.development.prepare({ ...request, checkId: "", purpose: "proposal-only" });
  assert.deepEqual(plan.verifierSources, []);
  await f.development.start(plan.id, plan.digest, false);
  await f.development.settled();
  assert.equal(f.development.status().current?.phase, "awaiting_changes");
  assert.match(readFileSync(join(f.root, "answer.mjs"), "utf8"), /41/);
  await f.development.apply(
    plan.id,
    plan.digest,
    f.development.status().current!.proposal!.proposal.digest,
  );
  assert.equal(f.development.status().current?.phase, "proposal_applied");
  await assert.rejects(f.development.prepareVerification(plan.id, plan.digest), /Proposal-only/);
  const restored = new DevelopmentService(
    f.access,
    new LocalExecutionHistory(f.history.directory),
    f.changes,
    { connections: [], checks: [] },
    { agentMs: 1, verifierMs: 1 },
  );
  t.after(() => restored.controller.close());
  assert.equal(restored.status().current?.phase, "proposal_applied");
  assert.equal(restored.status().current?.evidence, undefined);
  assert.equal(f.development.status().current?.evidence, undefined);
});
test("proposal-only purpose cannot smuggle a project check or unsupported purpose", async (t) => {
  const f = await setup(t);
  await assert.rejects(
    f.development.prepare({ ...request, purpose: "proposal-only" }),
    /cannot authorize/,
  );
  await assert.rejects(
    f.development.prepare({ ...request, purpose: "execute" as "proposal-only" }),
    /Unsupported/,
  );
});

test("text-only API proposal pipeline is independently authorized without a project executable", async (t) => {
  const f = await setup(t);
  const { OpenAIAdapter } = await import("../../dist/src/index.js");
  let sends = 0;
  const host: DevelopmentHost = {
    checks: [],
    connections: [
      {
        id: "api-proposals",
        provider: "openai-api",
        models: ["fixture-model"],
        maxOutputTokens: 1024,
        create: () =>
          new OpenAIAdapter({
            generation: { maxOutputTokens: 1024 },
            transport: {
              mode: "offline",
              async send(request) {
                sends++;
                const body = JSON.parse(request.body);
                assert.deepEqual(body.tools, []);
                assert.equal(body.tool_choice, "none");
                assert.equal(body.max_output_tokens, 1024);
                const input = JSON.parse(body.input[0].content[0].text).input;
                const bytes = new TextEncoder().encode(
                  JSON.stringify({
                    object: "response",
                    status: "completed",
                    output: [
                      {
                        type: "message",
                        role: "assistant",
                        status: "completed",
                        content: [{ type: "output_text", text: input }],
                      },
                    ],
                  }),
                );
                return {
                  status: 200,
                  headers: { "content-type": "application/json" },
                  body: (async function* () {
                    yield bytes;
                  })(),
                  cancel() {},
                };
              },
            },
          }),
      },
    ],
  };
  const service = new DevelopmentService(f.access, f.history, f.changes, host, {
    agentMs: 1,
    verifierMs: 1,
  });
  t.after(() => service.close());
  t.after(() => service.controller.close());
  const base = offlineDevelopmentConfiguration();
  service.controller.configure({
    ...base,
    agents: base.agents.map((agent) => ({
      ...agent,
      provider: "openai-api",
      connectionId: "api-proposals",
      model: "fixture-model",
    })),
    workflows: base.workflows.map((workflow) => ({ ...workflow, id: "api-proposal-workflow" })),
  });
  const plan = await service.prepare({
    ...request,
    workflowId: "api-proposal-workflow",
    purpose: "proposal-only",
    checkId: "",
  });
  await assert.rejects(service.start(plan.id, plan.digest, false));
  assert.equal(sends, 0);
  await service.start(plan.id, plan.digest, true);
  await service.settled();
  assert.equal(sends, 2);
  assert.equal(service.status().current?.phase, "awaiting_changes");
  assert.equal(service.status().current?.evidence, undefined);
  await service.apply(plan.id, plan.digest, service.status().current!.proposal!.proposal.digest);
  await assert.rejects(service.prepareVerification(plan.id, plan.digest), /Proposal-only/);
  assert.equal(sends, 2);
});

test("OpenRouter offline fixture stays proposal-only, requires live scope approval and keeps application separate", async (t) => {
  const f = await setup(t);
  const { OpenRouterAdapter, OPENROUTER_FREE_MODEL, OPENROUTER_FREE_ENDPOINT } = await import(
    "../../dist/src/index.js"
  );
  let sends = 0,
    forged = false;
  const quote: import("../../dist/src/index.js").OpenRouterFreeQuote = {
    model: OPENROUTER_FREE_MODEL,
    endpoint: OPENROUTER_FREE_ENDPOINT,
    checkedAt: new Date().toISOString(),
    pricing: { prompt: "0", completion: "0" },
    endpointPricing: { prompt: "0", completion: "0" },
    supportedParameters: [
      "max_tokens",
      "response_format",
      "tools",
      "tool_choice",
      "parallel_tool_calls",
    ],
  };
  const host: DevelopmentHost = {
    checks: f.host.checks,
    connections: [
      {
        id: "openrouter-free",
        provider: "openrouter-api",
        models: [OPENROUTER_FREE_MODEL],
        maxOutputTokens: 1024,
        create: () =>
          new OpenRouterAdapter({
            freeQuote: quote,
            generation: { maxOutputTokens: 1024 },
            transport: {
              mode: "offline",
              async send(request) {
                sends++;
                const body = JSON.parse(request.body);
                assert.equal(body.provider.allow_fallbacks, false);
                assert.equal(body.provider.max_price.prompt, 0);
                const input = JSON.parse(body.messages[1].content).input;
                const bytes = new TextEncoder().encode(
                  JSON.stringify({
                    object: "chat.completion",
                    model: OPENROUTER_FREE_MODEL,
                    choices: [
                      {
                        finish_reason: "stop",
                        message: {
                          role: "assistant",
                          content: forged
                            ? JSON.stringify({ status: "success", files: [] })
                            : input,
                        },
                      },
                    ],
                    usage: { cost: 0 },
                  }),
                );
                return {
                  status: 200,
                  headers: { "content-type": "application/json" },
                  body: (async function* () {
                    yield bytes;
                  })(),
                  cancel() {},
                };
              },
            },
          }),
      },
    ],
  };
  const service = new DevelopmentService(f.access, f.history, f.changes, host, {
    agentMs: 1,
    verifierMs: 1,
  });
  t.after(() => service.close());
  t.after(() => service.controller.close());
  const base = offlineDevelopmentConfiguration();
  const review = JSON.stringify({ summary: "Offline review fixture only" });
  const workflow = {
    ...base.workflows[0]!,
    id: "free-proposals",
    tasks: base.workflows[0]!.tasks.map((task, index) =>
      index === 1
        ? {
            ...task,
            input: review,
            acceptanceCriteria: [
              {
                id: "review",
                description: "Fixed offline fixture structure",
                verifierId: "text.equals",
                expected: review,
                referenceId: "offline/router-review/v1",
              },
            ],
          }
        : task,
    ),
  };
  service.controller.configure({
    ...base,
    agents: base.agents.map((agent) => ({
      ...agent,
      provider: "openrouter-api",
      connectionId: "openrouter-free",
      model: OPENROUTER_FREE_MODEL,
    })),
    workflows: [workflow],
  });
  await assert.rejects(service.prepare({ ...request, workflowId: workflow.id }), /proposal-only/);
  assert.equal(sends, 0);
  const plan = await service.prepare({
    ...request,
    workflowId: workflow.id,
    checkId: "",
    purpose: "proposal-only",
  });
  await assert.rejects(service.start(plan.id, plan.digest, false));
  assert.equal(sends, 0);
  await service.start(plan.id, plan.digest, true);
  await service.settled();
  assert.equal(sends, 2);
  assert.equal(service.status().current?.phase, "awaiting_changes");
  assert.match(readFileSync(join(f.root, "answer.mjs"), "utf8"), /41/);
  await service.apply(plan.id, plan.digest, service.status().current!.proposal!.proposal.digest);
  assert.equal(service.status().current?.phase, "proposal_applied");
  assert.equal(service.status().current?.evidence, undefined);
  await assert.rejects(service.prepareVerification(plan.id, plan.digest), /Proposal-only/);
  forged = true;
  const bad = await service.prepare({
    ...request,
    workflowId: workflow.id,
    checkId: "",
    purpose: "proposal-only",
  });
  await service.start(bad.id, bad.digest, true);
  await service.settled();
  assert.equal(sends, 3);
  assert.equal(service.status().current?.phase, "verification_failed");
  assert.equal(
    (await f.changes.list()).length,
    1,
    "self-reported success cannot create a second proposal",
  );
});

test("OpenRouter host loading rejects paid, stale, missing evidence and cross-provider credentials; published plan validates without requests", async (t) => {
  const f = await setup(t);
  const { OPENROUTER_FREE_MODEL, OPENROUTER_FREE_ENDPOINT } = await import(
    "../../dist/src/index.js"
  );
  const quote: import("../../dist/src/index.js").OpenRouterFreeQuote = {
    model: OPENROUTER_FREE_MODEL,
    endpoint: OPENROUTER_FREE_ENDPOINT,
    checkedAt: new Date().toISOString(),
    pricing: { prompt: "0", completion: "0" },
    endpointPricing: { prompt: "0", completion: "0" },
    supportedParameters: [
      "max_tokens",
      "response_format",
      "tools",
      "tool_choice",
      "parallel_tool_calls",
    ],
  };
  mkdirSync(join(f.base, ".state"));
  const connection = {
    id: "openrouter-free",
    provider: "openrouter-api",
    models: [OPENROUTER_FREE_MODEL],
    maxOutputTokens: 8192,
    freeQuote: quote,
  };
  const save = (value: unknown) =>
    writeFileSync(
      join(f.base, ".state", "development-host.json"),
      JSON.stringify({ connections: [value], checks: [] }),
    );
  save(connection);
  const host = await loadDevelopmentHost(f.base);
  assert.equal(host.connections[0]?.provider, "openrouter-api");
  const service = new DevelopmentService(f.access, f.history, f.changes, host, {
    agentMs: 1,
    verifierMs: 1,
  });
  t.after(() => service.controller.close());
  service.controller.configure(
    JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL("../../examples/openrouter-proposal-configuration.json", import.meta.url),
        ),
        "utf8",
      ),
    ),
  );
  assert.equal(service.controller.snapshot().agents.length, 3);
  assert.equal(service.controller.snapshot().run, null);
  for (const invalid of [
    { ...connection, models: ["particle-ai/particle-1"] },
    { ...connection, apiKeyEnvironmentVariable: "OPENAI_API_KEY" },
    { ...connection, freeQuote: null },
    {
      ...connection,
      freeQuote: { ...quote, checkedAt: new Date(Date.now() - 3600001).toISOString() },
    },
    {
      ...connection,
      freeQuote: { ...quote, endpointPricing: { prompt: "0", completion: "0", request: "0.1" } },
    },
  ]) {
    save(invalid);
    await assert.rejects(loadDevelopmentHost(f.base));
  }
});

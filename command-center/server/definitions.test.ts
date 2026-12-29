import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CommandController, defaultConfiguration } from "./controller.js";
import { validateDefinition } from "./definitions.js";
import { LocalExecutionHistory } from "../../dist/src/index.js";
import { startCommandServer } from "./server.js";
const bundle = () => ({
  format: "thala.definitions",
  schemaVersion: 1,
  id: "team",
  name: "Test team",
  version: "1.0.0",
  configuration: defaultConfiguration(),
  teams: [{ id: "group", name: "Team", agentIds: ["oracle", "aegis"] }],
});
function fixture(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), "thala-definitions-"));
  const history = new LocalExecutionHistory(join(root, "history"));
  const controller = new CommandController({ agentMs: 200, verifierMs: 1 }, { history });
  t.after(async () => {
    await controller.close();
    rmSync(root, { recursive: true, force: true });
  });
  return { root, history, controller, library: controller.definitions };
}
test("individual agent objects, versioned agents and teams normalize without granting authority", (t) => {
  const f = fixture(t),
    a = defaultConfiguration().agents[0]!;
  for (const value of [
    a,
    {
      format: "thala.agent",
      schemaVersion: 1,
      id: "portable-agent",
      name: "Portable",
      version: "2.0.0",
      agent: a,
    },
    {
      format: "thala.team",
      schemaVersion: 1,
      id: "portable-team",
      name: "Portable team",
      version: "1.0.0",
      agents: [a],
      team: { id: "group", name: "Group", agentIds: [a.id] },
    },
  ]) {
    const text = JSON.stringify(value),
      p = f.library.preview(text);
    assert.equal(p.bundle.configuration.workflows.length, 0);
    assert.equal(p.bundle.configuration.agents[0]?.id, a.id);
    f.library.save(text, p.digest);
    assert.equal(f.controller.snapshot().run, null);
  }
  const meta = f.library.list().items[0]?.agentSummaries?.[0];
  assert.equal(meta?.name, a.name);
  assert.ok(meta && !("instructions" in meta));
  for (const bad of [
    { format: "crewai", agents: [a] },
    { ...a, command: "exec" },
    {
      format: "thala.agent",
      schemaVersion: 1,
      id: "bad",
      name: "Bad",
      version: "1.0.0",
      agent: { ...a, permissions: ["shell"] },
    },
    { format: "thala.team", schemaVersion: 2, agents: [a] },
  ])
    assert.throws(() => f.library.preview(JSON.stringify(bad)));
});
test("versioned import previews and storage never configure or execute; activation is separate and criteria-reviewed", (t) => {
  const f = fixture(t),
    text = JSON.stringify(bundle()),
    initial = f.controller.configurationSnapshot();
  const p = f.library.preview(text);
  assert.ok(p.compatibility.every((c) => c.status === "supported"));
  assert.equal(f.controller.snapshot().run, null);
  f.library.save(text, p.digest);
  assert.deepEqual(f.controller.configurationSnapshot(), initial);
  assert.equal(f.controller.snapshot().run, null);
  const active = f.library.preview(text, "activate");
  assert.throws(() => f.library.activate(text, active.digest, false));
  f.library.activate(text, active.digest, true);
  assert.equal(f.controller.snapshot().run, null);
  assert.equal(
    f.history.readRecords().find((r) => r.kind === "definitions.activated")?.payload && true,
    true,
  );
});
test("unconfigured and incompatible connections are storable, never silently mapped or activated", (t) => {
  const f = fixture(t);
  for (const [provider, connectionId, status] of [
    ["openai-api", "openai-api", "unconfigured"],
    ["unknown-ai", "unknown", "incompatible"],
    ["offline", "offline-echo", "incompatible"],
  ] as const) {
    const b = bundle();
    b.id = `case-${provider}`;
    b.configuration = {
      agents: b.configuration.agents.map((a) => ({
        ...a,
        provider,
        connectionId,
        model: provider === "offline" ? "wrong-model" : a.model,
      })),
      workflows: b.configuration.workflows,
    };
    const text = JSON.stringify(b);
    const p = f.library.preview(text);
    assert.equal(p.compatibility[0]?.status, status);
    f.library.save(text, p.digest);
    assert.throws(() => f.library.activate(text, f.library.preview(text, "activate").digest, true));
    assert.equal(f.controller.snapshot().run, null);
  }
});
test("rejects credential, executable, policy, code-verifier and trusted receipt imports", () => {
  for (const field of [
    "apiKey",
    "credentials",
    "executable",
    "commands",
    "permissions",
    "trustedVerification",
  ]) {
    const b = bundle();
    const agent = b.configuration.agents[0]!;
    assert.throws(() =>
      validateDefinition(
        JSON.stringify({
          ...b,
          configuration: { ...b.configuration, agents: [{ ...agent, [field]: "secret" }] },
        }),
      ),
    );
  }
  const b = bundle(),
    workflow = b.configuration.workflows[0]!;
  for (const field of ["observationId", "policy", "trusted", "provenance"])
    assert.throws(() =>
      validateDefinition(
        JSON.stringify({
          ...b,
          configuration: {
            ...b.configuration,
            workflows: [
              {
                ...workflow,
                tasks: [
                  {
                    ...workflow.tasks[0],
                    acceptanceCriteria: [
                      { ...workflow.tasks[0]!.acceptanceCriteria[0], [field]: "authority" },
                    ],
                  },
                ],
              },
            ],
          },
        }),
      ),
    );
});
test("bad versions, malformed JSON, duplicate keys, oversize, missing references and invalid teams reject before storage", (t) => {
  const f = fixture(t);
  for (const text of [
    "{}",
    "{bad",
    '{"format":"x","format":"y"}',
    JSON.stringify({ ...bundle(), schemaVersion: 2 }),
    JSON.stringify({ ...bundle(), version: "latest" }),
    JSON.stringify({ ...bundle(), teams: [{ id: "x", name: "x", agentIds: ["missing"] }] }),
    " ".repeat(32769),
  ])
    assert.throws(() => f.library.preview(text));
  assert.equal(f.library.list().items.length, 0);
});
test("immutable versions, exact-content digest, stale preview and durable recovery preserve definitions", (t) => {
  const f = fixture(t),
    b = bundle(),
    text = JSON.stringify(b),
    p = f.library.preview(text);
  assert.throws(() => f.library.save(text.replace("Test team", "Changed"), p.digest));
  f.library.save(text, p.digest);
  assert.throws(() => f.library.preview(text));
  const next = JSON.stringify({ ...b, version: "1.0.1" }),
    p2 = f.library.preview(next);
  f.controller.configure(defaultConfiguration());
  f.library.save(next, p2.digest);
  const third = JSON.stringify({ ...b, version: "1.0.2" }),
    p3 = f.library.preview(third);
  const fourth = JSON.stringify({ ...b, version: "1.0.3" });
  f.library.save(fourth, f.library.preview(fourth).digest);
  assert.throws(() => f.library.save(third, p3.digest));
  const recovered = new CommandController(
    { agentMs: 1, verifierMs: 1 },
    { history: new LocalExecutionHistory(f.history.directory) },
  );
  t.after(() => recovered.close());
  assert.equal(recovered.definitions.list().items.length, 3);
  assert.deepEqual(recovered.definitions.export("team", "1.0.0"), b);
});
test("agent-only/team definitions store without workflows and activation merges without deleting workflows", (t) => {
  const f = fixture(t);
  const b = {
    ...bundle(),
    configuration: {
      agents: [{ ...defaultConfiguration().agents[0]!, id: "new-agent", name: "New agent" }],
      workflows: [],
    },
    teams: [{ id: "new-team", name: "Group", agentIds: ["new-agent"] }],
  };
  const text = JSON.stringify(b);
  f.library.save(text, f.library.preview(text).digest);
  f.library.activate(text, f.library.preview(text, "activate").digest, true);
  assert.equal(f.controller.configurationSnapshot().agents.length, 4);
  assert.equal(f.controller.configurationSnapshot().workflows.length, 3);
});
test("active runs prevent activation; storage failure cannot accept definitions", async (t) => {
  const f = fixture(t),
    text = JSON.stringify(bundle());
  f.library.save(text, f.library.preview(text).digest);
  const p = f.library.preview(text, "activate");
  f.controller.start("atlas-survey");
  assert.throws(() => f.library.activate(text, p.digest, true));
  assert.equal(f.controller.snapshot().run?.status, "running");
  f.controller.cancel();
  await f.controller.settled();
  const next = JSON.stringify({ ...bundle(), version: "2.0.0" });
  const before = f.library.preview(next);
  f.history.record = () => {
    throw Error("fixture storage failure");
  };
  assert.throws(() => f.library.save(next, before.digest));
  assert.equal(f.library.list().items.length, 1);
});
test("environment secrets are rejected rather than imported, and never returned as successful previews", (t) => {
  const f = fixture(t);
  const value = "fixture-sensitive-value-987654";
  const old = process.env.THALA_IMPORT_API_KEY;
  process.env.THALA_IMPORT_API_KEY = value;
  t.after(() => {
    if (old === undefined) delete process.env.THALA_IMPORT_API_KEY;
    else process.env.THALA_IMPORT_API_KEY = old;
  });
  const b = bundle();
  b.name = value;
  assert.throws(() => f.library.preview(JSON.stringify(b)));
});
test("definition routes require origin/session, bounded strict fields and do not run agents", async (t) => {
  const f = fixture(t);
  const app = await startCommandServer({ port: 0, controller: f.controller });
  t.after(() => app.close());
  const session = (await (await fetch(app.origin + "/api/session")).json()) as { token: string };
  const headers = {
    "content-type": "application/json",
    "x-thala-token": session.token,
    origin: app.origin,
  };
  const post = (path: string, body: unknown, h: Record<string, string> = headers) =>
    fetch(app.origin + path, { method: "POST", headers: h, body: JSON.stringify(body) });
  assert.equal((await post("/api/definitions/list", {}, {})).status, 403);
  assert.equal(
    (await post("/api/definitions/list", {}, { ...headers, origin: "https://outside.invalid" }))
      .status,
    403,
  );
  assert.equal((await post("/api/definitions/list", { command: "bad" })).status, 400);
  const text = JSON.stringify(bundle());
  const p = (await (await post("/api/definitions/preview", { text, mode: "store" })).json()) as {
    digest: string;
  };
  assert.equal((await post("/api/definitions/save", { text, digest: p.digest })).status, 200);
  assert.equal(
    (await post("/api/definitions/export", { id: "team", version: "1.0.0" })).status,
    200,
  );
  assert.equal(f.controller.snapshot().run, null);
});

test("concurrent library instances cannot claim the same durable revision", (t) => {
  const f = fixture(t);
  const other = new CommandController(
    { agentMs: 1, verifierMs: 1 },
    { history: new LocalExecutionHistory(f.history.directory) },
  );
  t.after(() => other.close());
  const text = JSON.stringify(bundle()),
    p = f.library.preview(text);
  const second = JSON.stringify({ ...bundle(), id: "other" }),
    p2 = other.definitions.preview(second);
  f.library.save(text, p.digest);
  assert.throws(() => other.definitions.save(second, p2.digest));
  assert.equal(f.library.list().items.length, 1);
  assert.equal(other.definitions.list().items.length, 0);
});

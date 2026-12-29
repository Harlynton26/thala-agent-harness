import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { LocalExecutionHistory } from "../../dist/src/history.js";
import { CommandController, defaultConfiguration } from "./controller.js";
import { startCommandServer } from "./server.js";
const fast = { agentMs: 1, verifierMs: 1 };
function store(t: { after(fn: () => void): void }) {
  const path = mkdtempSync(join(tmpdir(), "thala-room-recovery-"));
  t.after(() => {
    assert.equal(dirname(resolve(path)), resolve(tmpdir()));
    assert.ok(basename(path).startsWith("thala-room-recovery-"));
    rmSync(path, { recursive: true, force: true });
  });
  return new LocalExecutionHistory(path);
}
async function boundary(controller: CommandController) {
  for (let i = 0; i < 100; i++) {
    const run = controller.snapshot().run;
    if (run?.boundary) return run;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Boundary did not become available");
}
test("custom names/instructions and workflow persist; exact messages, handoffs, events and verification recover in sequence", async (t) => {
  const history = store(t);
  const controller = new CommandController(fast, { history });
  const config = defaultConfiguration();
  Object.assign(config.agents[0]!, {
    name: "Custom reader",
    role: "Receipt analyst",
    instructions: "Custom offline instructions.",
  });
  controller.configure(config);
  controller.start("atlas-survey");
  await controller.settled();
  const run = controller.snapshot().run!;
  assert.equal(run.status, "succeeded");
  const room = run.room!;
  assert.deepEqual(
    room.map((item) => item.sequence),
    room.map((_, index) => index + 1),
  );
  assert.equal(room.filter((item) => item.kind === "message").length, 6);
  assert.equal(room.filter((item) => item.kind === "handoff").length, 2);
  assert.ok(
    room.find((item) => item.kind === "message")!.text.includes("Custom offline instructions."),
  );
  const response = room.findIndex((item) => item.kind === "message" && item.role === "agent");
  const checked = room.findIndex((item) => item.kind === "verification");
  const transfer = room.findIndex((item) => item.kind === "handoff");
  assert.ok(response < checked && checked < transfer);
  assert.ok(room.some((item) => item.text === "task.succeeded"));
  await controller.close();
  const recovered = new CommandController(fast, {
    history: new LocalExecutionHistory(history.directory),
  });
  t.after(() => recovered.close());
  assert.deepEqual(recovered.snapshot().run?.room, room);
  assert.deepEqual(recovered.snapshot().run?.result, run.result);
  assert.equal(recovered.snapshot().configuration?.agents[0]?.name, "Custom reader");
  assert.equal(recovered.snapshot().run?.recovered, true);
});
test("human continuation is identity-bound, single-use, recorded and cannot override verification", async (t) => {
  const controller = new CommandController(fast, { history: store(t) });
  t.after(() => controller.close());
  const config = defaultConfiguration();
  const workflow = config.workflows.find((item) => item.id === "human-review")!;
  Object.assign(workflow.tasks[1]!, { input: "WRONG" });
  controller.configure(config);
  controller.start("human-review");
  const run = await boundary(controller);
  assert.ok(!run.room!.some((item) => item.kind === "message" && item.taskId === "analyze"));
  assert.throws(() => controller.intervene("wrong", run.boundary!.id, "no"));
  assert.throws(() => controller.intervene(run.id!, "stale", "no"));
  controller.intervene(run.id!, run.boundary!.id, "Proceed with the existing reference.");
  assert.throws(() => controller.intervene(run.id!, run.boundary!.id, "Duplicate continuation"));
  await controller.settled();
  assert.equal(controller.snapshot().run?.status, "failed");
  assert.equal(controller.snapshot().run?.result?.results[2]?.status, "skipped");
  assert.ok(
    controller
      .snapshot()
      .run?.room?.some((item) => item.text === "Proceed with the existing reference."),
  );
});
test("cancelling a paused workflow clears the boundary without dispatch or handoff", async (t) => {
  const controller = new CommandController(fast, { history: store(t) });
  t.after(() => controller.close());
  controller.start("human-review");
  const run = await boundary(controller);
  controller.cancel();
  await controller.settled();
  assert.equal(controller.snapshot().run?.status, "cancelled");
  assert.equal(controller.snapshot().run?.boundary, undefined);
  assert.ok(
    !controller
      .snapshot()
      .run?.room?.some((item) => item.kind === "message" && item.taskId === "analyze"),
  );
  assert.throws(() => controller.intervene(run.id!, run.boundary!.id, "Too late"));
});
test("snapshots and durable notes redact secrets; configuration cannot introduce credentials or live connections", async (t) => {
  const history = new LocalExecutionHistory(store(t).directory, {
    secrets: ["fixture-note-sensitive-810"],
  });
  const controller = new CommandController(fast, { history });
  t.after(() => controller.close());
  for (const field of ["executable", "credentials", "permissions", "endpoint"]) {
    const config = defaultConfiguration();
    Object.assign(config.agents[0]!, { [field]: "not-allowed" });
    assert.throws(() => controller.configure(config));
  }
  const live = defaultConfiguration();
  Object.assign(live.agents[0]!, { connectionId: "openai-api", provider: "openai-api" });
  assert.throws(() => controller.configure(live));
  const secret = defaultConfiguration();
  Object.assign(secret.agents[0]!, { instructions: "fixture-note-sensitive-810" });
  assert.throws(() => controller.configure(secret));
  controller.start("human-review");
  const run = await boundary(controller);
  controller.intervene(run.id!, run.boundary!.id, "fixture-note-sensitive-810");
  await controller.settled();
  assert.ok(!JSON.stringify(controller.snapshot()).includes("fixture-note-sensitive-810"));
  assert.ok(!JSON.stringify(history.readRecords()).includes("fixture-note-sensitive-810"));
  assert.ok(
    controller
      .snapshot()
      .run?.room?.some((item) => item.redacted && item.text.includes("[REDACTED]")),
  );
});
test("an incomplete recovered room requires reconciliation and never recreates a continuation", async (t) => {
  const history = store(t);
  const id = randomUUID();
  history.record(
    "room.started",
    { runId: id },
    {
      order: 1,
      run: {
        id,
        workflowId: "human-review",
        mode: "offline",
        status: "running",
        startedAt: new Date().toISOString(),
        durationMs: 0,
        taskDurations: {},
        events: [],
        room: [],
        configuration: defaultConfiguration(),
      },
    },
  );
  const controller = new CommandController(fast, { history });
  t.after(() => controller.close());
  assert.equal(controller.snapshot().run?.status, "error");
  assert.match(controller.snapshot().run!.error!, /Reconciliation/);
  assert.equal(controller.snapshot().run?.boundary, undefined);
  assert.equal(controller.snapshot().run?.room?.length, 0);
});
test("missing or duplicate message sequence is an explicit recovery error", (t) => {
  const history = store(t);
  const id = randomUUID();
  history.record(
    "room.started",
    { runId: id },
    {
      order: 1,
      run: {
        id,
        workflowId: "atlas-survey",
        mode: "offline",
        status: "running",
        startedAt: new Date().toISOString(),
        durationMs: 0,
        taskDurations: {},
        events: [],
        room: [],
        configuration: defaultConfiguration(),
      },
    },
  );
  history.record(
    "room.entry",
    { runId: id },
    {
      sequence: 2,
      timestamp: new Date().toISOString(),
      kind: "message",
      role: "agent",
      text: "A gap must not be hidden",
      redacted: false,
    },
  );
  assert.throws(() => new CommandController(fast, { history }), /ordering/);
});
test("room write failure rejects the operation and cannot leave a successful result", async (t) => {
  const history = store(t);
  const controller = new CommandController(fast, { history });
  t.after(() => controller.close());
  const write = history.record.bind(history);
  history.record = (kind, identity, payload) => {
    if (kind === "room.entry") throw new Error("Synthetic room failure");
    write(kind, identity, payload);
  };
  controller.start("atlas-survey");
  await controller.settled();
  assert.equal(controller.snapshot().run?.status, "error");
  assert.equal(controller.snapshot().run?.result, undefined);
});
test("configuration, history selection and intervention endpoints require validated requests and current boundaries", async (t) => {
  const app = await startCommandServer({
    port: 0,
    controller: new CommandController(fast, { history: store(t) }),
  });
  t.after(() => app.close());
  const session = (await (await fetch(app.origin + "/api/session")).json()) as { token: string };
  const post = (path: string, body: unknown, origin = app.origin) =>
    fetch(app.origin + path, {
      method: "POST",
      headers: { origin, "x-thala-token": session.token, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  assert.equal(
    (await post("/api/configuration", { configuration: defaultConfiguration() })).status,
    202,
  );
  assert.equal(
    (
      await post("/api/configuration", {
        configuration: defaultConfiguration(),
        executable: "not-allowed",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await post(
        "/api/configuration",
        { configuration: defaultConfiguration() },
        "https://attacker.invalid",
      )
    ).status,
    403,
  );
  assert.equal(
    (await post("/api/runs/current/continue", { roomId: "old", boundaryId: "old", note: "" }))
      .status,
    409,
  );
  app.controller.start("atlas-survey");
  await app.controller.settled();
  const id = app.controller.snapshot().run!.id;
  assert.equal((await post("/api/history/select", { id })).status, 202);
  assert.equal((await post("/api/history/select", { id, path: "no" })).status, 400);
  const before = app.controller.snapshot().run!.room!.length;
  assert.equal((await post("/api/history/select", { id })).status, 202);
  assert.equal(app.controller.snapshot().run!.room!.length, before);
});

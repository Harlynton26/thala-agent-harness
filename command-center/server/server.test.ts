import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CommandController } from "./controller.js";
import { startCommandServer } from "./server.js";
import type { Snapshot } from "./contracts.js";

const fast = () => new CommandController({ agentMs: 2, verifierMs: 1 });
async function session(app: Awaited<ReturnType<typeof startCommandServer>>) {
  const response = await fetch(`${app.origin}/api/session`);
  assert.equal(response.status, 200);
  return (await response.json()) as { token: string; snapshot: Snapshot };
}
function post(
  app: Awaited<ReturnType<typeof startCommandServer>>,
  token: string,
  path: string,
  body: unknown,
) {
  return fetch(app.origin + path, {
    method: "POST",
    headers: { origin: app.origin, "x-thala-token": token, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
test("offline engine success preserves real events, independent evidence, and sequential handoffs", async () => {
  const controller = fast();
  const seen: Snapshot[] = [];
  const unsubscribe = controller.subscribe((value) => seen.push(value));
  controller.start("atlas-survey");
  await controller.settled();
  const run = controller.snapshot().run!;
  assert.equal(run.result?.status, "succeeded");
  assert.equal(run.events.filter((event) => event.type === "task.handoff").length, 2);
  assert.equal(run.events.filter((event) => event.type === "task.verified").length, 3);
  assert.equal(run.events[0]?.type, "run.started");
  assert.equal(run.events.at(-1)?.type, "run.finished");
  assert.ok(run.durationMs > 0);
  assert.ok(run.taskDurations.survey! > 0);
  for (const result of run.result!.results) {
    assert.equal(result.status, "succeeded");
    if (result.status !== "succeeded") throw new Error();
    assert.equal(result.verification.criteria[0]?.evidence[0]?.actual, result.output);
  }
  const handoffIndex = run.events.findIndex((event) => event.type === "task.handoff");
  assert.ok(
    run.events
      .slice(0, handoffIndex)
      .some((event) => event.type === "task.verified" && event.taskId === "survey"),
  );
  assert.ok(seen.length > 10);
  seen[0]!.agents[0]!.name = "tamper"; // snapshots cannot rewrite the registry
  assert.equal(controller.snapshot().agents[0]?.name, "ORACLE");
  unsubscribe();
  await controller.close();
});
test("incorrect nonempty candidate fails verification and blocks the final agent", async () => {
  const controller = fast();
  controller.start("verification-check");
  await controller.settled();
  const run = controller.snapshot().run!;
  assert.equal(run.status, "failed");
  const result = run.result!.results[1]!;
  assert.ok(result.status === "failed" && result.failureKind === "verification");
  assert.equal(result.output, "PATTERN: UNCONFIRMED");
  assert.equal(result.verification.criteria[0]?.evidence[0]?.expected, "PATTERN: STABLE");
  assert.equal(result.verification.criteria[0]?.evidence[0]?.actual, "PATTERN: UNCONFIRMED");
  assert.equal(run.result!.results[2]?.status, "skipped");
  assert.equal(run.events.filter((event) => event.type === "task.handoff").length, 1);
  assert.ok(!run.events.some((event) => event.type === "task.started" && event.taskId === "seal"));
  await controller.close();
});
test("cancellation reaches the engine during execution without late handoffs", async () => {
  const controller = new CommandController({ agentMs: 5000, verifierMs: 1 });
  controller.start("atlas-survey");
  assert.throws(() => controller.start("atlas-survey"));
  controller.cancel();
  await controller.settled();
  const snapshot = controller.snapshot();
  assert.equal(snapshot.run?.status, "cancelled");
  assert.equal(snapshot.run?.result?.results[0]?.status, "cancelled");
  assert.equal(snapshot.run?.result?.results[1]?.status, "skipped");
  assert.equal(snapshot.run?.events.filter((event) => event.type === "task.handoff").length, 0);
  assert.throws(() => controller.cancel());
  await controller.close();
});
test("cancellation also interrupts the separate verification stage", async () => {
  const controller = new CommandController({ agentMs: 1, verifierMs: 5000 });
  controller.start("atlas-survey");
  await new Promise((resolve) => setTimeout(resolve, 30));
  controller.cancel();
  await controller.settled();
  const result = controller.snapshot().run!.result!.results[0]!;
  assert.ok(result.status === "cancelled" && result.stage === "verification");
  await controller.close();
});
test("closing an active controller cancels its work and releases subscribers", async () => {
  const controller = new CommandController({ agentMs: 5000, verifierMs: 1 });
  controller.start("atlas-survey");
  await controller.close();
  assert.equal(controller.snapshot().run?.status, "cancelled");
});
test(
  "the configured task deadline reaches the UI result without a downstream handoff",
  { timeout: 10_000 },
  async () => {
    const controller = new CommandController({ agentMs: 30_000, verifierMs: 1 });
    controller.start("atlas-survey");
    await controller.settled();
    const run = controller.snapshot().run!;
    assert.equal(run.status, "timed_out");
    assert.equal(run.result?.results[0]?.status, "timed_out");
    assert.equal(run.result?.results[1]?.status, "skipped");
    assert.ok(run.events.some((event) => event.type === "task.timed_out"));
    assert.ok(!run.events.some((event) => event.type === "task.handoff"));
    await controller.close();
  },
);
test("loopback HTTP interface exposes only fixed offline operations", async (t) => {
  const app = await startCommandServer({ port: 0, controller: fast() });
  t.after(() => app.close());
  assert.match(app.origin, /^http:\/\/127\.0\.0\.1:/);
  const { token, snapshot } = await session(app);
  assert.equal(snapshot.run, null);
  assert.equal(snapshot.agents.length, 3);
  assert.equal((await post(app, token, "/api/runs", { workflow: "atlas-survey" })).status, 202);
  await app.controller.settled();
  assert.equal(app.controller.snapshot().run?.status, "succeeded");
  assert.equal(
    (await post(app, token, "/api/runs", { workflow: "verification-check" })).status,
    202,
  );
  await app.controller.settled();
  assert.equal(app.controller.snapshot().run?.status, "failed");
});
test("host, origin, fetch metadata, and session validation fail closed", async (t) => {
  const app = await startCommandServer({ port: 0, controller: fast() });
  t.after(() => app.close());
  const { token } = await session(app);
  assert.equal(
    (await fetch(app.origin + "/api/session", { headers: { origin: "https://attacker.invalid" } }))
      .status,
    403,
  );
  assert.equal(
    (await fetch(app.origin + "/api/session", { headers: { "sec-fetch-site": "cross-site" } }))
      .status,
    403,
  );
  assert.equal(
    (await fetch(app.origin + "/api/session", { headers: { "sec-fetch-site": "same-site" } }))
      .status,
    403,
  );
  assert.equal((await fetch(app.origin + "/api/events")).status, 403);
  assert.equal(
    (await fetch(app.origin + "/api/events", { headers: { "x-thala-token": "0".repeat(64) } }))
      .status,
    403,
  );
  assert.equal(
    (await fetch(app.origin + "/api/events", { headers: { "x-thala-token": "é".repeat(64) } }))
      .status,
    403,
  );
  assert.equal(
    (
      await fetch(app.origin + "/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json", "x-thala-token": token },
        body: '{"workflow":"atlas-survey"}',
      })
    ).status,
    403,
  );
  const hostStatus = await new Promise<number>((resolve) => {
    const req = request(
      app.origin + "/api/session",
      { headers: { host: "attacker.invalid" } },
      (response) => {
        response.resume();
        resolve(response.statusCode!);
      },
    );
    req.end();
  });
  assert.equal(hostStatus, 403);
  assert.equal(app.controller.snapshot().run, null);
});
test("malformed, oversized, and arbitrary execution requests are rejected", async (t) => {
  const app = await startCommandServer({ port: 0, controller: fast() });
  t.after(() => app.close());
  const { token } = await session(app);
  for (const body of [
    null,
    [],
    {},
    { workflow: "shell" },
    { workflow: "atlas-survey", command: "ignored" },
    { workflow: "atlas-survey", allowLiveRequests: true },
  ]) {
    assert.equal((await post(app, token, "/api/runs", body)).status, 400);
  }
  assert.equal((await post(app, token, "/api/runs", { workflow: "x".repeat(2048) })).status, 413);
  assert.equal(
    (await post(app, token, "/api/runs/current/cancel", { id: "arbitrary" })).status,
    400,
  );
  assert.equal((await post(app, token, "/api/runs/current/cancel", {})).status, 409);
  const headers = {
    origin: app.origin,
    "x-thala-token": token,
    "content-type": "application/json",
  };
  assert.equal(
    (await fetch(app.origin + "/api/runs", { method: "POST", headers, body: "{" })).status,
    400,
  );
  assert.equal(
    (
      await fetch(app.origin + "/api/runs", {
        method: "POST",
        headers: { ...headers, "content-type": "text/plain" },
        body: "{}",
      })
    ).status,
    415,
  );
  for (const path of [
    "/api/exec",
    "/api/files",
    "/api/runs?workflow=atlas-survey",
    "/api/events?token=secret",
    "/.env",
    "/package.json",
    "/server/main.ts",
    "/%2e%2e/package.json",
  ]) {
    assert.equal(
      (await fetch(app.origin + path, { headers: { "x-thala-token": token } })).status,
      404,
    );
  }
  assert.equal(app.controller.snapshot().run, null);
});
test("HTTP cancellation and conflict handling reflect actual active work", async (t) => {
  const app = await startCommandServer({
    port: 0,
    controller: new CommandController({ agentMs: 5000, verifierMs: 1 }),
  });
  t.after(() => app.close());
  const { token } = await session(app);
  assert.equal((await post(app, token, "/api/runs", { workflow: "atlas-survey" })).status, 202);
  assert.equal((await post(app, token, "/api/runs", { workflow: "atlas-survey" })).status, 409);
  assert.equal((await post(app, token, "/api/runs/current/cancel", {})).status, 202);
  await app.controller.settled();
  assert.equal(app.controller.snapshot().run?.status, "cancelled");
});
test("SSE delivers live engine snapshots, bounds clients, and cleans up connections", async (t) => {
  const app = await startCommandServer({ port: 0, controller: fast() });
  t.after(() => app.close());
  const { token } = await session(app);
  const controls: AbortController[] = [];
  const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
  for (let i = 0; i < 8; i++) {
    const aborter = new AbortController();
    controls.push(aborter);
    const response = await fetch(app.origin + "/api/events", {
      signal: aborter.signal,
      headers: { "x-thala-token": token },
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type")!, /text\/event-stream/);
    const reader = response.body!.getReader();
    readers.push(reader);
    assert.match(new TextDecoder().decode((await reader.read()).value), /event: snapshot/);
  }
  assert.equal(
    (await fetch(app.origin + "/api/events", { headers: { "x-thala-token": token } })).status,
    429,
  );
  await post(app, token, "/api/runs", { workflow: "atlas-survey" });
  await app.controller.settled();
  let wire = "";
  while (!wire.includes('"result":')) {
    const chunk = await readers[0]!.read();
    wire += new TextDecoder().decode(chunk.value);
  }
  assert.match(wire, /task\.handoff/);
  assert.match(wire, /Exact text comparison/);
  await post(app, token, "/api/runs", { workflow: "verification-check" });
  await app.controller.settled();
  let nextWire = "";
  while (!nextWire.includes("PATTERN: UNCONFIRMED")) {
    const chunk = await readers[0]!.read();
    assert.equal(chunk.done, false, "event connection must survive normal burst backpressure");
    nextWire += new TextDecoder().decode(chunk.value);
  }
  assert.match(nextWire, /verification-check/);
  for (const control of controls) control.abort();
  await Promise.all(readers.map((reader) => reader.cancel().catch(() => {})));
});
test("static serving uses only preloaded build assets and restrictive security headers", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "thala-center-fixture-"));
  await mkdir(join(root, "assets"));
  await writeFile(join(root, "index.html"), "<!doctype html><title>THALA fixture</title>");
  await writeFile(join(root, "assets", "index-123.js"), "/* fixture */");
  await writeFile(join(root, "private.txt"), "not served");
  const app = await startCommandServer({ port: 0, staticRoot: root, controller: fast() });
  t.after(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });
  const response = await fetch(app.origin);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /THALA fixture/);
  assert.match(response.headers.get("content-security-policy")!, /frame-ancestors 'none'/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.equal((await fetch(app.origin + "/assets/index-123.js")).status, 200);
  assert.equal((await fetch(app.origin + "/private.txt")).status, 404);
  assert.equal((await fetch(app.origin + "/assets/../private.txt")).status, 404);
});
test("server refuses invalid ports and controller refuses unknown workflows", async () => {
  await assert.rejects(startCommandServer({ port: -1 }));
  const controller = fast();
  assert.throws(() => controller.start("arbitrary" as "atlas-survey"));
  assert.equal(controller.snapshot().run, null);
  await controller.close();
});

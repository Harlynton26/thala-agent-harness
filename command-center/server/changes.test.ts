import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
  existsSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { LocalExecutionHistory } from "../../dist/src/history.js";
import { LocalAccess } from "./local-access.js";
import { ChangeService } from "./changes.js";
import { startCommandServer } from "./server.js";
async function fixture(t: { after(fn: () => void | Promise<void>): void }) {
  const base = mkdtempSync(join(tmpdir(), "thala-changes-"));
  const root = join(base, "project");
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "one.ts"), "export const value = 1;\n");
  writeFileSync(join(root, "src", "two.ts"), "export const other = 2;\n");
  const history = new LocalExecutionHistory(join(base, "history"));
  const policy = {
    workspaces: [{ id: "project", name: "Isolated fixture", path: root }],
    previews: [],
  };
  const access = new LocalAccess(policy, history);
  await access.connectWorkspace("project");
  const service = new ChangeService(access, history, process.env.THALA_TEST_GIT);
  t.after(() => {
    assert.equal(dirname(resolve(base)), resolve(tmpdir()));
    assert.ok(basename(base).startsWith("thala-changes-"));
    rmSync(base, { recursive: true, force: true });
  });
  return { base, root, history, policy, access, service };
}
const agent = { kind: "agent" as const, id: "offline-reviewer" };
const input = {
  files: [
    { path: "src/one.ts", content: "export const value = 3;\n" },
    { path: "src/new.ts", content: "export const added = true;\n" },
  ],
};
const approval = (view: Awaited<ReturnType<ChangeService["propose"]>>) =>
  [view.proposal.id, view.proposal.digest, view.proposal.files.map((item) => item.path)] as const;
test("proposals do not write; exact human approval applies changes with independent byte evidence and durable recovery", async (t) => {
  const f = await fixture(t);
  const view = await f.service.propose(agent, input);
  assert.equal(readFileSync(join(f.root, "src/one.ts"), "utf8"), "export const value = 1;\n");
  assert.equal(existsSync(join(f.root, "src/new.ts")), false);
  assert.equal((await f.service.list())[0]?.status, "proposed");
  const result = await f.service.approveAndApply(...approval(view));
  assert.equal(result.status, "applied");
  assert.equal(result.evidence.length, 2);
  assert.ok(result.evidence.every((item) => item.passed));
  assert.equal(readFileSync(join(f.root, "src/new.ts"), "utf8"), input.files[1]!.content);
  assert.equal(
    (await new ChangeService(f.access, new LocalExecutionHistory(f.history.directory)).list())[0]
      ?.status,
    "applied",
  );
  for (const kind of [
    "change.proposed",
    "change.approved",
    "change.started",
    "change.verified",
    "change.applied",
  ])
    assert.ok(f.history.readRecords().some((item) => item.kind === kind));
  await assert.rejects(f.service.approveAndApply(...approval(view)));
  assert.deepEqual(
    readdirSync(join(f.root, "src")).filter((name) => name.startsWith(".thala")),
    [],
  );
});
for (const path of [
  "../escape.ts",
  "/escape.ts",
  "C:/escape.ts",
  "src/../one.ts",
  "src\\one.ts",
  "src/one.ts:stream",
  "src/%2e%2e/one.ts",
  ".env",
  ".git/config",
  "src/api-key.ts",
  "src/config.json",
  "node_modules/file.ts",
  "src/CON.ts",
  "src/one.ts.",
])
  test(`proposal boundary rejects ${path}`, async (t) => {
    const f = await fixture(t);
    await assert.rejects(f.service.propose(agent, { files: [{ path, content: "rejected" }] }));
  });
test("links and Windows junctions cannot be proposed or substituted after approval", async (t) => {
  const f = await fixture(t);
  const outside = join(f.base, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "one.ts"), "outside");
  symlinkSync(outside, join(f.root, "linked"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(
    f.service.propose(agent, { files: [{ path: "linked/one.ts", content: "no" }] }),
  );
  const view = await f.service.propose(agent, { files: [input.files[0]] });
  rmSync(join(f.root, "src"), { recursive: true });
  symlinkSync(outside, join(f.root, "src"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(f.service.approveAndApply(...approval(view)));
  assert.equal(readFileSync(join(outside, "one.ts"), "utf8"), "outside");
});
test("malformed, deletion, duplicate paths, oversized, binary and sensitive proposals fail closed", async (t) => {
  const f = await fixture(t);
  for (const data of [
    { files: [] },
    { files: [{ path: "src/one.ts", delete: true }] },
    { files: [input.files[0], input.files[0]] },
    { files: [{ path: "src/new.ts", content: "x".repeat(32769) }] },
    { files: [{ path: "src/new.ts", content: "\0" }] },
    { files: [{ path: "src/new.ts", content: "api_key=fixture-sensitive-value" }] },
  ])
    await assert.rejects(f.service.propose(agent, data));
  writeFileSync(join(f.root, "src/one.ts"), "password=fixture-private-value");
  await assert.rejects(f.service.propose(agent, input));
  assert.equal(
    f.history.readRecords().some((item) => JSON.stringify(item).includes("fixture-private-value")),
    false,
  );
});
test("approval content/path tampering, stale files, appeared new files and wrong workspace are rejected before writes", async (t) => {
  const f = await fixture(t);
  const view = await f.service.propose(agent, input);
  await assert.rejects(
    f.service.approveAndApply(
      view.proposal.id,
      "0".repeat(64),
      view.proposal.files.map((item) => item.path),
    ),
  );
  await assert.rejects(
    f.service.approveAndApply(view.proposal.id, view.proposal.digest, ["src/two.ts"]),
  );
  writeFileSync(join(f.root, "src/one.ts"), "human edited");
  await assert.rejects(f.service.approveAndApply(...approval(view)));
  assert.equal(readFileSync(join(f.root, "src/one.ts"), "utf8"), "human edited");
  assert.ok(f.history.readRecords().some((item) => item.kind === "change.rejected"));
  const newView = await f.service.propose(agent, {
    files: [{ path: "src/new.ts", content: "new content" }],
  });
  writeFileSync(join(f.root, "src/new.ts"), "human created");
  await assert.rejects(f.service.approveAndApply(...approval(newView)));
  await f.access.disconnectWorkspace();
  await assert.rejects(f.service.approveAndApply(...approval(view)));
});
test("concurrent services and restarted duplicate applications cannot replay the same file version", async (t) => {
  const f = await fixture(t);
  const a = await f.service.propose(agent, { files: [input.files[0]] });
  const b = await f.service.propose(agent, {
    files: [{ path: "src/one.ts", content: "different proposal" }],
  });
  const other = new ChangeService(
    new LocalAccess(f.policy, new LocalExecutionHistory(f.history.directory)),
    new LocalExecutionHistory(f.history.directory),
  );
  const results = await Promise.allSettled([
    f.service.approveAndApply(...approval(a)),
    other.approveAndApply(...approval(b)),
  ]);
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
  await assert.rejects(other.approveAndApply(...approval(a)));
  await assert.rejects(other.approveAndApply(...approval(b)));
  const clean = await fixture(t);
  const first = await clean.service.propose(agent, { files: [input.files[0]] });
  await clean.service.approveAndApply(...approval(first));
  const current = readFileSync(join(clean.root, "src/one.ts"), "utf8");
  const next = await clean.service.propose(agent, {
    files: [{ path: "src/one.ts", content: current + "// legitimate later change\n" }],
  });
  assert.equal((await clean.service.approveAndApply(...approval(next))).status, "applied");
});
test("partial failure preserves completed writes and requires reconciliation after restart without replay or rollback", async (t) => {
  const f = await fixture(t);
  const view = await f.service.propose(agent, input);
  const original = f.access.writeChange.bind(f.access);
  let writes = 0;
  f.access.writeChange = async (...args) => {
    if (++writes === 2) throw new Error("fixture I/O failure");
    return original(...args);
  };
  await assert.rejects(f.service.approveAndApply(...approval(view)), /Reconciliation/);
  assert.equal(readFileSync(join(f.root, "src/one.ts"), "utf8"), input.files[0]!.content);
  assert.equal(existsSync(join(f.root, "src/new.ts")), false);
  const recovered = new ChangeService(f.access, new LocalExecutionHistory(f.history.directory));
  assert.equal((await recovered.list())[0]?.status, "reconciliation_required");
  await assert.rejects(recovered.approveAndApply(...approval(view)));
  assert.equal(writes, 2);
  await assert.rejects(
    recovered.propose(agent, {
      files: [{ path: "src/one.ts", content: "new attempt over ambiguous file" }],
    }),
    /reconciliation/,
  );
});
test("real process interruption after a write is recovered as ambiguous and never automatically repeated", async (t) => {
  const f = await fixture(t);
  const view = await f.service.propose(agent, input);
  const child = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("./fixtures/change-interrupt.js", import.meta.url)),
      f.root,
      f.history.directory,
      view.proposal.id,
      view.proposal.digest,
    ],
    { shell: false, windowsHide: true, timeout: 10000, encoding: "utf8" },
  );
  assert.equal(child.status, 73, child.stderr);
  assert.equal(readFileSync(join(f.root, "src/one.ts"), "utf8"), input.files[0]!.content);
  const restored = new ChangeService(
    new LocalAccess(f.policy, new LocalExecutionHistory(f.history.directory)),
    new LocalExecutionHistory(f.history.directory),
  );
  assert.equal((await restored.list())[0]?.status, "reconciliation_required");
  await assert.rejects(restored.approveAndApply(...approval(view)));
  assert.equal(existsSync(join(f.root, "src/new.ts")), false);
});
test("storage failure before dispatch or after a write never produces successful application", async (t) => {
  const f = await fixture(t);
  const record = f.history.record.bind(f.history);
  f.history.record = () => {
    throw new Error("storage unavailable");
  };
  await assert.rejects(f.service.propose(agent, input));
  f.history.record = record;
  const view = await f.service.propose(agent, input);
  f.history.record = (kind, identity, payload) => {
    if (kind === "change.approved") throw new Error("full disk");
    record(kind, identity, payload);
  };
  await assert.rejects(f.service.approveAndApply(...approval(view)));
  assert.equal(readFileSync(join(f.root, "src/one.ts"), "utf8"), "export const value = 1;\n");
  f.history.record = record;
  assert.equal((await f.service.list())[0]?.status, "reconciliation_required");
  const fresh = await fixture(t);
  const second = await fresh.service.propose(agent, input);
  const saved = fresh.history.record.bind(fresh.history);
  fresh.history.record = (kind, identity, payload) => {
    if (kind === "change.verified") throw new Error("audit failure");
    saved(kind, identity, payload);
  };
  await assert.rejects(fresh.service.approveAndApply(...approval(second)));
  assert.equal((await fresh.service.list())[0]?.status, "reconciliation_required");
  assert.equal(
    fresh.history.readRecords().some((item) => item.kind === "change.applied"),
    false,
  );
});
test("corrupt or tampered durable proposal records cannot authorize writes", async (t) => {
  const f = await fixture(t);
  const view = await f.service.propose(agent, input);
  const original = f.history.readRecords.bind(f.history);
  f.history.readRecords = () =>
    original().map((item) =>
      item.kind === "change.proposed"
        ? {
            ...item,
            payload: {
              ...view.proposal,
              files: [{ ...view.proposal.files[0], content: "tampered" }],
            },
          }
        : item,
    );
  await assert.rejects(f.service.list(), /integrity/);
  await assert.rejects(f.service.approveAndApply(...approval(view)));
  f.history.readRecords = original;
  const recordFile = readdirSync(join(f.history.directory, "records"))[0]!;
  writeFileSync(join(f.history.directory, "records", recordFile), "{");
  await assert.rejects(f.service.list(), /Corrupt/);
});
test("reserved but unaudited interrupted proposal is not available after restart", async (t) => {
  const f = await fixture(t);
  const view = await f.service.propose(agent, input);
  const logicalOperationId = `change/proposal/${view.proposal.id}`;
  f.history.reserve(
    {
      runId: view.proposal.id,
      taskExecutionId: randomUUID(),
      attemptId: randomUUID(),
      logicalOperationId,
    },
    { logicalOperationId, repeatability: "non-repeatable" },
    view.proposal.digest,
  );
  assert.equal((await f.service.list())[0]?.status, "reconciliation_required");
  await assert.rejects(f.service.approveAndApply(...approval(view)));
});
test("final verification rejects a previously written target changed while another target is applied", async (t) => {
  const f = await fixture(t);
  const view = await f.service.propose(agent, input);
  const write = f.access.writeChange.bind(f.access);
  let writes = 0;
  f.access.writeChange = async (...args) => {
    await write(...args);
    if (++writes === 2) writeFileSync(join(f.root, "src/one.ts"), "concurrent human edit");
  };
  await assert.rejects(f.service.approveAndApply(...approval(view)), /Reconciliation/);
  assert.equal((await f.service.list())[0]?.status, "reconciliation_required");
  assert.equal(readFileSync(join(f.root, "src/one.ts"), "utf8"), "concurrent human edit");
});
test("same-byte file replacement invalidates captured file identity and proposal data cannot be mutated after creation", async (t) => {
  const f = await fixture(t);
  const data = structuredClone(input);
  const view = await f.service.propose(agent, data);
  data.files[0]!.content = "changed caller data";
  view.proposal.files[0]!.content = "changed returned object";
  assert.equal((await f.service.list())[0]!.proposal.files[0]!.content, input.files[0]!.content);
  const bytes = readFileSync(join(f.root, "src/one.ts"));
  rmSync(join(f.root, "src/one.ts"));
  writeFileSync(join(f.root, "src/one.ts"), bytes);
  await assert.rejects(f.service.approveAndApply(...approval(view)));
});
test("offline mock agent runs through independent verification and proposes without applying", async (t) => {
  const f = await fixture(t);
  const view = await f.service.offlineExample();
  assert.equal(view.proposal.author.id, "offline-change-fixture");
  assert.equal(existsSync(join(f.root, "thala-proposal-demo.txt")), false);
  assert.ok(
    f.history
      .readRecords()
      .some(
        (item) =>
          item.kind === "task.outcome" &&
          (item.payload as { status: string }).status === "succeeded",
      ),
  );
  await f.service.approveAndApply(...approval(view));
  const modified = await f.service.offlineExample();
  assert.notEqual(modified.proposal.files[0]?.before, null);
  assert.equal(modified.status, "proposed");
});
test("recovery rejects successful application claims without independently recorded matching evidence", async (t) => {
  const f = await fixture(t);
  const view = await f.service.propose(agent, { files: [input.files[0]] });
  await f.service.approveAndApply(...approval(view));
  const records = f.history.readRecords.bind(f.history);
  f.history.readRecords = () => records().filter((item) => item.kind !== "change.verified");
  assert.equal((await f.service.list())[0]?.status, "reconciliation_required");
  await assert.rejects(f.service.approveAndApply(...approval(view)));
});
test("a newly configured secret in historical source is not exposed through recovered proposal views", async (t) => {
  const f = await fixture(t);
  const view = await f.service.propose(agent, input);
  const redacting = new LocalExecutionHistory(f.history.directory, {
    secrets: ["export const value"],
  });
  const recovered = new ChangeService(new LocalAccess(f.policy, redacting), redacting);
  await assert.rejects(recovered.list(), /sensitive/);
  await assert.rejects(recovered.approveAndApply(...approval(view)));
  assert.equal(readFileSync(join(f.root, "src/one.ts"), "utf8"), "export const value = 1;\n");
});
test("change routes require token, exact human request, same origin and reject arbitrary command fields", async (t) => {
  const f = await fixture(t);
  const app = await startCommandServer({ port: 0, localAccess: f.access, changes: f.service });
  t.after(() => app.close());
  const session = (await (await fetch(app.origin + "/api/session")).json()) as { token: string };
  const headers = {
    origin: app.origin,
    "content-type": "application/json",
    "x-thala-token": session.token,
  };
  assert.equal(
    (
      await fetch(app.origin + "/api/changes/offline", {
        method: "POST",
        headers: { ...headers, origin: "http://localhost:9999" },
        body: "{}",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(app.origin + "/api/changes/offline", {
        method: "POST",
        headers,
        body: '{"command":"anything"}',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await fetch(app.origin + "/api/changes/apply", {
        method: "POST",
        headers,
        body: '{"id":"x","digest":"x","paths":[]}',
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await fetch(app.origin + "/api/changes/list", {
        method: "POST",
        headers: { origin: app.origin, "content-type": "application/json" },
        body: "{}",
      })
    ).status,
    403,
  );
});
test("Git status and selected diff are bounded, read-only, credential-filtered and do not run external diff hooks", async (t) => {
  const f = await fixture(t);
  const executable = process.env.THALA_TEST_GIT;
  if (!executable) {
    t.skip(
      "Optional real Git fixture requires host-configured THALA_TEST_GIT; never discovered from browser input",
    );
    return;
  }
  const git = (...args: string[]) => {
    const result = spawnSync(executable, args, {
      cwd: f.root,
      shell: false,
      windowsHide: true,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  git("init", "--quiet");
  git("add", "src/one.ts");
  git(
    "-c",
    "user.name=Offline fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "core.hooksPath=",
    "commit",
    "--quiet",
    "-m",
    "fixture",
  );
  writeFileSync(join(f.root, "src/one.ts"), "export const value = 9;\n");
  writeFileSync(join(f.root, ".env"), "sensitive");
  git("config", "diff.external", join(f.base, "must-not-execute"));
  const beforeIndex = readFileSync(join(f.root, ".git/index"));
  const status = await f.service.inspectGit("status");
  assert.equal(status.status, "available");
  assert.match(status.text, /src\/one.ts/);
  assert.doesNotMatch(status.text, /\.env/);
  const diff = await f.service.inspectGit("diff", "src/one.ts");
  assert.equal(diff.status, "available");
  assert.match(diff.text, /export const value = 9/);
  await assert.rejects(f.service.inspectGit("diff", ".env"));
  await assert.rejects(f.service.inspectGit("diff", "../outside.ts"));
  assert.deepEqual(readFileSync(join(f.root, ".git/index")), beforeIndex);
  const outside = join(f.base, "other-project");
  mkdirSync(join(outside, "src"), { recursive: true });
  writeFileSync(join(outside, "src/one.ts"), "OUTSIDE_APPROVED_WORKSPACE");
  git("config", "core.worktree", outside);
  const scoped = await f.service.inspectGit("diff", "src/one.ts");
  assert.equal(scoped.status, "available");
  assert.match(scoped.text, /export const value = 9/);
  assert.doesNotMatch(scoped.text, /OUTSIDE_APPROVED_WORKSPACE/);
  const included = join(f.base, "included.gitconfig");
  writeFileSync(included, '[filter "fixture"]\nclean = must-not-execute\n');
  git("config", "include.path", included);
  assert.equal((await f.service.inspectGit("status")).status, "unavailable");
  git("config", "--unset", "include.path");
  assert.equal(
    (await new ChangeService(f.access, f.history).inspectGit("status")).status,
    "unavailable",
  );
  // Git can execute clean/process filters during status/diff. Refuse configured filters before either command.
  writeFileSync(join(f.root, ".gitattributes"), "*.ts filter=fixture\n");
  git("config", "filter.fixture.clean", "this-must-never-execute");
  assert.equal((await f.service.inspectGit("status")).status, "unavailable");
  assert.equal((await f.service.inspectGit("diff", "src/one.ts")).status, "unavailable");
  writeFileSync(join(f.root, ".git/commondir"), outside);
  await assert.rejects(f.service.inspectGit("status"), /metadata/);
});
test("large native Git diff output is bounded and reported unavailable rather than rendered partially as complete", async (t) => {
  const f = await fixture(t);
  const executable = process.env.THALA_TEST_GIT;
  if (!executable) {
    t.skip("Optional native Git fixture requires THALA_TEST_GIT");
    return;
  }
  const git = (...args: string[]) => {
    const result = spawnSync(executable, args, { cwd: f.root, shell: false, windowsHide: true });
    assert.equal(result.status, 0);
  };
  git("init", "--quiet");
  writeFileSync(join(f.root, "src/one.ts"), "a\n".repeat(32000));
  git("add", "src/one.ts");
  writeFileSync(join(f.root, "src/one.ts"), "b\n".repeat(32000));
  const result = await f.service.inspectGit("diff", "src/one.ts");
  assert.equal(result.status, "unavailable");
  assert.equal(result.truncated, true);
  assert.ok(result.text.length < 200);
  let requests = 0;
  const remote = createServer((_req, res) => {
    requests++;
    res.writeHead(503);
    res.end();
  });
  await new Promise<void>((done) => remote.listen(0, "127.0.0.1", done));
  t.after(() => new Promise<void>((done) => remote.close(() => done())));
  const address = remote.address();
  assert.ok(address && typeof address !== "string");
  git("config", "extensions.partialClone", "origin");
  git("config", "remote.origin.promisor", "true");
  git("config", "remote.origin.url", `http://127.0.0.1:${address.port}`);
  const entries = spawnSync(executable, ["ls-files", "--stage", "src/one.ts"], {
    cwd: f.root,
    shell: false,
    windowsHide: true,
    encoding: "utf8",
  });
  assert.equal(entries.status, 0);
  const blob = entries.stdout.split(" ")[1]!;
  assert.match(blob, /^[a-f0-9]{40,64}$/);
  rmSync(join(f.root, ".git/objects", blob.slice(0, 2), blob.slice(2)));
  const missing = await f.service.inspectGit("diff", "src/one.ts");
  assert.equal(missing.status, "unavailable");
  assert.equal(requests, 0, "missing objects must not trigger lazy remote fetching");
});

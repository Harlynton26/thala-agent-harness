import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { LocalExecutionHistory } from "../../dist/src/history.js";
import { LocalAccess } from "./local-access.js";
import { GitService } from "./git-service.js";
import { emptyGitPolicy, githubUrl, validateGitPolicy, loadGitPolicy } from "./git-policy.js";
import { startCommandServer } from "./server.js";
import type { GitActionView, GitPolicy } from "./git-contracts.js";
const gitTest = process.env.THALA_TEST_GIT ? test : test.skip;
async function fixture(t: { after(fn: () => void | Promise<void>): void }, gitEnabled = true) {
  const executable = process.env.THALA_TEST_GIT;
  assert.ok(executable, "Host must explicitly select THALA_TEST_GIT for controlled Git fixtures");
  const base = mkdtempSync(join(tmpdir(), "thala-git-test-"));
  const root = join(base, "project with spaces");
  const remote = join(base, "remote.git");
  mkdirSync(root);
  t.after(() => {
    assert.equal(dirname(resolve(base)), resolve(tmpdir()));
    assert.ok(basename(base).startsWith("thala-git-test-"));
    rmSync(base, { recursive: true, force: true });
  });
  const hooks = join(base, "empty-hooks");
  mkdirSync(hooks);
  const environment = Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      ["PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP"].includes(name.toUpperCase()),
    ),
  );
  Object.assign(environment, {
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  });
  const git = (...args: string[]) => {
    const result = spawnSync(
      executable,
      ["-c", "core.hooksPath=" + hooks, "-c", "commit.gpgSign=false", ...args],
      {
        cwd: root,
        env: environment,
        shell: false,
        windowsHide: true,
        encoding: "utf8",
        timeout: 10000,
      },
    );
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  if (gitEnabled) {
    git("init", "--quiet", "-b", "main");
    writeFileSync(join(root, "one.ts"), "export const one = 1;\n");
    git("add", "one.ts");
    git(
      "-c",
      "user.name=Offline fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "fixture baseline",
    );
    git("init", "--quiet", "--bare", remote);
    git("remote", "add", "origin", remote);
    writeFileSync(join(root, "one.ts"), "export const one = 2;\n");
    writeFileSync(join(root, "two.ts"), "export const two = 2;\n");
  }
  const history = new LocalExecutionHistory(join(base, "history"));
  const approvals = {
    workspaces: [{ id: "project", name: "Isolated Git fixture", path: root }],
    previews: [],
  };
  const access = new LocalAccess(approvals, history);
  await access.connectWorkspace("project");
  const policy: GitPolicy = {
    ...emptyGitPolicy,
    localWorkspaces: ["project"],
    author: { name: "Offline fixture", email: "fixture@example.invalid" },
  };
  const fixtures = [{ workspaceId: "project", remote: "origin", path: remote, branch: "main" }];
  const service = new GitService(access, history, executable, policy, fixtures);
  return {
    base,
    root,
    remote,
    git,
    history,
    access,
    service,
    policy,
    fixtures,
    executable,
    approvals,
  };
}
const approve = (service: GitService, view: GitActionView) =>
  service.approve(view.action.id, view.action.digest);
gitTest(
  "detects non-Git projects without breaking ordinary approved workspace access",
  async (t) => {
    const f = await fixture(t, false);
    writeFileSync(join(f.root, "notes.txt"), "offline local project");
    assert.equal((await f.service.inspect()).available, false);
    assert.equal((await f.access.read("notes.txt")).text, "offline local project");
  },
);
gitTest(
  "separate staging, exact staged review, local commit and destination-bound push require independent approvals",
  async (t) => {
    const f = await fixture(t);
    const before = f.git("rev-parse", "HEAD");
    let state = await f.service.inspect();
    assert.equal(state.available, true, state.reason);
    assert.equal(state.branch, "main");
    assert.equal(state.remotes[0]?.permitted, true);
    assert.equal(state.files.length, 2);
    const stage = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: ["one.ts"],
    });
    assert.equal(f.git("diff", "--cached"), "");
    assert.equal(stage.action.kind, "stage");
    const staged = await approve(f.service, stage);
    assert.equal(staged.status, "completed");
    state = await f.service.inspect();
    assert.match(state.stagedDiff, /export const one = 2/);
    assert.doesNotMatch(state.stagedDiff, /export const two/);
    assert.equal(f.git("rev-parse", "HEAD"), before);
    assert.equal(
      state.reconciliationRequired,
      false,
      JSON.stringify(
        (await f.service.actions()).map((item) => ({
          kind: item.action.kind,
          status: item.status,
        })),
      ),
    );
    const rawIndex = readFileSync(join(f.root, ".git/index"));
    const repeated = await f.service.inspect();
    assert.deepEqual(readFileSync(join(f.root, ".git/index")), rawIndex);
    assert.equal(
      repeated.fingerprint,
      state.fingerprint,
      JSON.stringify(
        Object.keys(state).filter(
          (key) =>
            JSON.stringify(state[key as keyof typeof state]) !==
            JSON.stringify(repeated[key as keyof typeof state]),
        ),
      ),
    );
    const commit = await f.service.prepare("commit", {
      fingerprint: state.fingerprint,
      message: "Explicit offline fixture commit",
    });
    assert.equal(commit.action.stagedDiff, state.stagedDiff);
    assert.equal(f.git("rev-parse", "HEAD"), before);
    const committed = await approve(f.service, commit);
    assert.equal(committed.status, "completed");
    const head = f.git("rev-parse", "HEAD");
    assert.notEqual(head, before);
    assert.equal(f.git("show", "HEAD:one.ts"), "export const one = 2;");
    assert.equal(f.git("ls-remote", "--heads", f.remote), "");
    state = await f.service.inspect();
    assert.equal(state.stagedDiff, "");
    const push = await f.service.prepare("push", {
      fingerprint: state.fingerprint,
      remote: "origin",
    });
    assert.equal(push.action.destination?.push, f.remote);
    assert.equal(push.action.branch, "main");
    assert.equal(push.action.commit, head);
    assert.equal(f.git("ls-remote", "--heads", f.remote), "");
    const pushed = await approve(f.service, push);
    assert.equal(pushed.status, "completed");
    assert.match(pushed.evidence, new RegExp(head));
    assert.equal(
      f.git("ls-remote", "--heads", f.remote, "refs/heads/main"),
      `${head}\trefs/heads/main`,
    );
    assert.equal(
      (
        await new GitService(
          f.access,
          new LocalExecutionHistory(f.history.directory),
          f.executable,
          f.policy,
          f.fixtures,
        ).actions()
      )[0]?.status,
      "completed",
    );
    await assert.rejects(approve(f.service, push));
    for (const kind of [
      "git.prepared",
      "git.approved",
      "git.started",
      "git.completed",
      "git.rejected",
    ])
      assert.ok(f.history.readRecords().some((item) => item.kind === kind));
  },
);
gitTest(
  "stale file bytes, index, HEAD and remotes invalidate exact approvals without dispatch",
  async (t) => {
    const f = await fixture(t);
    let state = await f.service.inspect();
    const prepared = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: ["one.ts"],
    });
    writeFileSync(join(f.root, "one.ts"), "human change\n");
    await assert.rejects(approve(f.service, prepared));
    assert.equal(f.git("diff", "--cached"), "");
    state = await f.service.inspect();
    const changedIndex = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: ["one.ts"],
    });
    f.git("add", "two.ts");
    await assert.rejects(approve(f.service, changedIndex));
    state = await f.service.inspect();
    const changedHead = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: ["one.ts"],
    });
    f.git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "Human branch advance",
    );
    await assert.rejects(approve(f.service, changedHead));
    state = await f.service.inspect();
    const remote = await f.service.prepare("push", {
      fingerprint: state.fingerprint,
      remote: "origin",
    });
    f.git("remote", "set-url", "origin", "https://github.com/example/changed.git");
    await assert.rejects(approve(f.service, remote));
    assert.equal(f.git("ls-remote", "--heads", f.remote), "");
  },
);
for (const path of [
  "../escape.ts",
  "/outside.ts",
  "C:/outside.ts",
  ".env",
  ".git/config",
  "one.ts:stream",
  "%2e%2e/x.ts",
  "missing.ts",
])
  gitTest(`staging rejects unapproved path ${path}`, async (t) => {
    const f = await fixture(t);
    const state = await f.service.inspect();
    await assert.rejects(
      f.service.prepare("stage", { fingerprint: state.fingerprint, paths: [path] }),
    );
    assert.equal(f.git("diff", "--cached"), "");
  });
gitTest(
  "junctions, sensitive staged files and incomplete staged reviews cannot authorize a commit",
  async (t) => {
    const f = await fixture(t);
    const outside = join(f.base, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "outside.ts"), "outside");
    symlinkSync(outside, join(f.root, "linked"), process.platform === "win32" ? "junction" : "dir");
    const state = await f.service.inspect();
    assert.ok(state.omitted > 0);
    await assert.rejects(
      f.service.prepare("stage", { fingerprint: state.fingerprint, paths: ["linked/outside.ts"] }),
    );
    writeFileSync(join(f.root, ".env"), "api_key=fixture-only-secret");
    f.git("add", ".env");
    const blocked = await f.service.inspect();
    assert.equal(blocked.available, true);
    assert.ok(blocked.blockedStaged > 0);
    assert.doesNotMatch(JSON.stringify(blocked), /fixture-only-secret/);
    await assert.rejects(
      f.service.prepare("commit", { fingerprint: blocked.fingerprint, message: "must reject" }),
    );
  },
);
gitTest(
  "repo hooks and signing programs are not executed; filters, includes and rewrites are rejected",
  async (t) => {
    const f = await fixture(t);
    const marker = join(f.base, "hook-ran");
    writeFileSync(
      join(f.root, ".git/hooks/pre-commit"),
      `#!/bin/sh\necho bad > "${marker.replaceAll("\\", "/")}"\n`,
      { mode: 0o755 },
    );
    writeFileSync(
      join(f.root, ".git/hooks/pre-push"),
      `#!/bin/sh\necho bad > "${marker.replaceAll("\\", "/")}"\n`,
      { mode: 0o755 },
    );
    f.git("config", "commit.gpgSign", "true");
    f.git("config", "gpg.program", "must-never-execute");
    let state = await f.service.inspect();
    await approve(
      f.service,
      await f.service.prepare("stage", { fingerprint: state.fingerprint, paths: ["one.ts"] }),
    );
    state = await f.service.inspect();
    await approve(
      f.service,
      await f.service.prepare("commit", {
        fingerprint: state.fingerprint,
        message: "No hooks or signer",
      }),
    );
    state = await f.service.inspect();
    await approve(
      f.service,
      await f.service.prepare("push", { fingerprint: state.fingerprint, remote: "origin" }),
    );
    assert.equal(existsSync(marker), false);
    for (const [key, value] of [
      ["filter.unsafe.clean", "must-never-execute"],
      ["include.path", "missing-file"],
      ["url.ext::bad.insteadOf", "https://github.com/"],
    ]) {
      f.git("config", key!, value!);
      assert.equal((await f.service.inspect()).available, false);
      f.git("config", "--unset", key!);
    }
  },
);
gitTest(
  "approval tampering, duplicate and concurrent approvals cannot replay staging",
  async (t) => {
    const f = await fixture(t);
    const state = await f.service.inspect();
    const stage = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: ["one.ts"],
    });
    await assert.rejects(f.service.approve(stage.action.id, "0".repeat(64)));
    const fresh = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: ["one.ts"],
    });
    const other = new GitService(
      new LocalAccess(f.approvals, new LocalExecutionHistory(f.history.directory)),
      new LocalExecutionHistory(f.history.directory),
      f.executable,
      f.policy,
      f.fixtures,
    );
    const results = await Promise.allSettled([approve(f.service, fresh), approve(other, fresh)]);
    assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
    await assert.rejects(approve(f.service, fresh));
  },
);
gitTest("storage failure and interrupted reservations fail closed across restart", async (t) => {
  const f = await fixture(t);
  const state = await f.service.inspect();
  const action = await f.service.prepare("stage", {
    fingerprint: state.fingerprint,
    paths: ["one.ts"],
  });
  const record = f.history.record.bind(f.history);
  f.history.record = (kind, identity, payload) => {
    if (kind === "git.approved") throw new Error("fixture storage failure");
    record(kind, identity, payload);
  };
  await assert.rejects(approve(f.service, action));
  assert.equal(f.git("diff", "--cached"), "");
  f.history.record = record;
  const recovered = new GitService(
    f.access,
    new LocalExecutionHistory(f.history.directory),
    f.executable,
    f.policy,
    f.fixtures,
  );
  assert.equal((await recovered.actions())[0]?.status, "reconciliation_required");
  assert.equal((await recovered.inspect()).reconciliationRequired, true);
  await assert.rejects(
    recovered.prepare("stage", {
      fingerprint: (await recovered.inspect()).fingerprint,
      paths: ["one.ts"],
    }),
  );
});
gitTest(
  "unrecorded reservation alone is ambiguous; existing locks are never removed or stolen",
  async (t) => {
    const f = await fixture(t);
    const state = await f.service.inspect();
    const action = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: ["one.ts"],
    });
    const logicalOperationId = `git/action/${action.action.id}`;
    f.history.reserve(
      {
        runId: action.action.id,
        taskExecutionId: randomUUID(),
        attemptId: randomUUID(),
        logicalOperationId,
      },
      { logicalOperationId, repeatability: "non-repeatable" },
      action.action.digest,
    );
    assert.equal((await f.service.actions())[0]?.status, "reconciliation_required");
    await assert.rejects(approve(f.service, action));
    const clean = await fixture(t);
    const snapshot = await clean.service.inspect();
    const request = await clean.service.prepare("stage", {
      fingerprint: snapshot.fingerprint,
      paths: ["one.ts"],
    });
    writeFileSync(join(clean.root, ".git/index.lock"), "owned by another Git client");
    await assert.rejects(approve(clean.service, request));
    assert.equal(
      readFileSync(join(clean.root, ".git/index.lock"), "utf8"),
      "owned by another Git client",
    );
  },
);
gitTest(
  "remote credentials are hidden and host policy rejects arbitrary destinations and shell helpers",
  async (t) => {
    const f = await fixture(t);
    f.git(
      "remote",
      "set-url",
      "origin",
      "https://user:fixture-secret@github.com/example/project.git",
    );
    const state = await f.service.inspect();
    assert.equal(state.available, true);
    assert.doesNotMatch(JSON.stringify(state), /fixture-secret|user:/);
    assert.equal(state.remotes[0]?.permitted, false);
    await assert.rejects(
      f.service.prepare("push", { fingerprint: state.fingerprint, remote: "origin" }),
    );
    assert.equal(
      githubUrl("https://github.com/Owner/project.git"),
      "https://github.com/Owner/project.git",
    );
    assert.equal(githubUrl("ssh://github.com/Owner/project.git"), null);
    for (const helper of [
      "git-credential-manager",
      "!anything",
      "C:/Program Files/helper.exe",
      "/tmp/helper;bad",
    ])
      assert.throws(() => validateGitPolicy({ ...f.policy, credentialHelper: helper }));
    assert.deepEqual(await loadGitPolicy(f.root), emptyGitPolicy);
    mkdirSync(join(f.root, ".state"));
    writeFileSync(join(f.root, ".state/git-policy.json"), "{invalid fixture-secret");
    await assert.rejects(
      loadGitPolicy(f.root),
      (error) => error instanceof Error && !error.message.includes("fixture-secret"),
    );
    writeFileSync(
      join(f.root, ".state/git-policy.json"),
      JSON.stringify(f.policy) + " trailing data",
    );
    await assert.rejects(loadGitPolicy(f.root));
    writeFileSync(join(f.root, ".state/git-policy.json"), " ".repeat(16385));
    await assert.rejects(loadGitPolicy(f.root));
  },
);
gitTest(
  "non-fast-forward push rejection is recorded as uncertain and never retried or forced",
  async (t) => {
    const f = await fixture(t);
    let state = await f.service.inspect();
    await approve(
      f.service,
      await f.service.prepare("push", { fingerprint: state.fingerprint, remote: "origin" }),
    );
    f.git("config", "user.name", "Offline fixture");
    f.git("config", "user.email", "fixture@example.invalid");
    f.git("add", "two.ts");
    f.git("commit", "--quiet", "-m", "remote ahead fixture");
    const ahead = f.git("rev-parse", "HEAD");
    f.git("push", "--quiet", "origin", "HEAD:refs/heads/main");
    f.git("update-ref", "refs/heads/main", f.git("rev-parse", "HEAD~1"), ahead);
    state = await f.service.inspect();
    const request = await f.service.prepare("push", {
      fingerprint: state.fingerprint,
      remote: "origin",
    });
    await assert.rejects(approve(f.service, request));
    assert.equal(
      f.git("ls-remote", "--heads", f.remote, "refs/heads/main"),
      `${ahead}\trefs/heads/main`,
    );
    assert.equal((await f.service.actions())[0]?.status, "reconciliation_required");
  },
);
gitTest("HTTP Git APIs enforce origin, session, strict fields and separate approval", async (t) => {
  const f = await fixture(t);
  const app = await startCommandServer({ port: 0, localAccess: f.access, git: f.service });
  t.after(() => app.close());
  const session = (await (await fetch(app.origin + "/api/session")).json()) as { token: string };
  const headers = {
    origin: app.origin,
    "content-type": "application/json",
    "x-thala-token": session.token,
  };
  assert.equal(
    (
      await fetch(app.origin + "/api/repository/state", {
        method: "POST",
        headers: { ...headers, origin: "http://localhost:9999" },
        body: "{}",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(app.origin + "/api/repository/prepare", {
        method: "POST",
        headers,
        body: JSON.stringify({
          kind: "stage",
          data: { fingerprint: "", paths: ["one.ts"], command: "arbitrary" },
        }),
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await fetch(app.origin + "/api/repository/approve", {
        method: "POST",
        headers: { origin: app.origin, "content-type": "application/json" },
        body: "{}",
      })
    ).status,
    403,
  );
  assert.equal(f.git("diff", "--cached"), "");
});
gitTest(
  "expired approvals and concurrent distinct requests cannot silently apply a changed index",
  async (t) => {
    const f = await fixture(t);
    const state = await f.service.inspect();
    const expired = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: ["one.ts"],
    });
    const now = Date.now;
    Date.now = () => now() + 600000;
    try {
      await assert.rejects(approve(f.service, expired));
    } finally {
      Date.now = now;
    }
    assert.equal(f.git("diff", "--cached"), "");
    const a = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: ["one.ts"],
    });
    const b = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: ["two.ts"],
    });
    const other = new GitService(
      f.access,
      new LocalExecutionHistory(f.history.directory),
      f.executable,
      f.policy,
      f.fixtures,
    );
    const results = await Promise.allSettled([approve(f.service, a), approve(other, b)]);
    assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
    assert.equal(f.git("diff", "--cached", "--name-only").split("\n").length, 1);
  },
);
gitTest(
  "a process interrupted after index publication requires reconciliation after restart",
  async (t) => {
    const f = await fixture(t);
    const state = await f.service.inspect();
    const action = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: ["one.ts"],
    });
    const child = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("./fixtures/git-interrupt.js", import.meta.url)),
        f.root,
        f.remote,
        f.history.directory,
        f.executable,
        action.action.id,
        action.action.digest,
      ],
      { shell: false, windowsHide: true, encoding: "utf8", timeout: 20000 },
    );
    assert.equal(child.status, 73, child.stderr);
    assert.match(f.git("diff", "--cached"), /export const one = 2/);
    const recovered = new GitService(
      f.access,
      new LocalExecutionHistory(f.history.directory),
      f.executable,
      f.policy,
      f.fixtures,
    );
    assert.equal((await recovered.actions())[0]?.status, "reconciliation_required");
    await assert.rejects(approve(recovered, action));
    assert.equal((await recovered.inspect()).reconciliationRequired, true);
  },
);
gitTest(
  "unborn repositories can commit locally and multi-file staging preserves previously staged files",
  async (t) => {
    const initial = await fixture(t, false);
    initial.git("init", "--quiet", "-b", "main");
    writeFileSync(join(initial.root, "notes.txt"), "Initial approved text\n");
    let state = await initial.service.inspect();
    assert.equal(state.available, true);
    assert.equal(state.head, null);
    assert.equal(state.remotes.length, 0);
    await approve(
      initial.service,
      await initial.service.prepare("stage", {
        fingerprint: state.fingerprint,
        paths: ["notes.txt"],
      }),
    );
    state = await initial.service.inspect();
    assert.match(state.stagedDiff, /Initial approved text/);
    await approve(
      initial.service,
      await initial.service.prepare("commit", {
        fingerprint: state.fingerprint,
        message: "Initial human-approved fixture commit",
      }),
    );
    assert.match(initial.git("rev-parse", "HEAD"), /^[a-f0-9]{40,64}$/);
    const f = await fixture(t);
    f.git("add", "two.ts");
    writeFileSync(join(f.root, "three.ts"), "export const three = 3;\n");
    state = await f.service.inspect();
    const request = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: ["one.ts", "three.ts"],
    });
    await approve(f.service, request);
    assert.deepEqual(f.git("diff", "--cached", "--name-only").split("\n").sort(), [
      "one.ts",
      "three.ts",
      "two.ts",
    ]);
  },
);
gitTest(
  "staged gitlinks hidden by porcelain cannot bypass full staged-content review",
  async (t) => {
    const f = await fixture(t);
    f.git("add", "one.ts");
    const commit = f.git("rev-parse", "HEAD");
    f.git("update-index", "--add", "--cacheinfo", `160000,${commit},nested`);
    const state = await f.service.inspect();
    assert.equal(state.available, true);
    assert.match(state.stagedDiff, /one.ts/);
    assert.ok(
      state.blockedStaged > 0,
      "all staged paths must have independently reviewable supported content",
    );
    await assert.rejects(
      f.service.prepare("commit", {
        fingerprint: state.fingerprint,
        message: "Must not include a hidden gitlink",
      }),
    );
    assert.equal(f.git("rev-parse", "HEAD"), commit);
  },
);

gitTest(
  "aggregate review budget omits whole files while preserving exact staging and blocking incomplete staged commits",
  async (t) => {
    const f = await fixture(t);
    for (let i = 0; i < 6; i++)
      writeFileSync(join(f.root, `large-${i}.ts`), "// " + String(i) + "x".repeat(48000) + "\n");
    let state = await f.service.inspect();
    assert.equal(state.available, true, state.diagnostic);
    assert.ok(state.omitted > 0);
    assert.ok(Buffer.byteLength(JSON.stringify(state)) < 524288);
    assert.ok(state.files.some((file) => file.path === "one.ts"));
    const selected = state.files.find((file) => file.canStage)!;
    const stage = await f.service.prepare("stage", {
      fingerprint: state.fingerprint,
      paths: [selected.path],
    });
    const omitted = Array.from({ length: 6 }, (_, i) => `large-${i}.ts`).find(
      (path) => !state.files.some((file) => file.path === path),
    )!;
    writeFileSync(join(f.root, omitted), "// changed omitted file\n");
    await assert.rejects(approve(f.service, stage));
    state = await f.service.inspect();
    await approve(
      f.service,
      await f.service.prepare("stage", { fingerprint: state.fingerprint, paths: [selected.path] }),
    );
    assert.equal(f.git("show", ":" + selected.path), selected.content.trim());
    f.git("add", "large-0.ts", "large-1.ts", "large-2.ts");
    state = await f.service.inspect();
    assert.equal(state.available, true);
    assert.ok(state.blockedStaged > 0);
    await assert.rejects(
      f.service.prepare("commit", {
        fingerprint: state.fingerprint,
        message: "Must not accept an incomplete review",
      }),
    );
  },
);

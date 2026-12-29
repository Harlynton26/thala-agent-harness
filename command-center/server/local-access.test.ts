import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  linkSync,
  renameSync,
} from "node:fs";
import { tmpdir, homedir } from "node:os";
import { basename, dirname, join, parse, resolve } from "node:path";
import { createServer } from "node:http";
import { LocalExecutionHistory } from "../../dist/src/history.js";
import {
  LocalAccess,
  approvedOrigin,
  validateApprovals,
  loadLocalApprovals,
} from "./local-access.js";
import { startCommandServer } from "./server.js";
import { CommandController } from "./controller.js";
function fixture(t: { after(fn: () => void | Promise<void>): void }) {
  const base = mkdtempSync(join(tmpdir(), "thala-local-test-"));
  const root = join(base, "project");
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "hello.ts"), 'export const hello = "ocean";\n');
  const history = new LocalExecutionHistory(join(base, "journal"));
  t.after(() => {
    assert.equal(dirname(resolve(base)), resolve(tmpdir()));
    assert.ok(basename(base).startsWith("thala-local-test-"));
    rmSync(base, { recursive: true, force: true });
  });
  const policy = {
    workspaces: [{ id: "project", name: "Project fixture", path: root }],
    previews: [],
  };
  return { base, root, history, policy, access: new LocalAccess(policy, history) };
}
test("workspace reads are read-only, relative, bounded and restore the exact approved selection", async (t) => {
  const f = fixture(t);
  assert.equal((await f.access.status()).workspace.status, "disconnected");
  await f.access.connectWorkspace("project");
  const listing = await f.access.list("");
  assert.deepEqual(
    listing.entries.map((item) => item.name),
    ["src"],
  );
  assert.equal((await f.access.list("src")).entries[0]?.path, "src/hello.ts");
  const file = await f.access.read("src/hello.ts");
  assert.equal(file.text, 'export const hello = "ocean";\n');
  assert.equal(file.redacted, false);
  const recovered = new LocalAccess(f.policy, new LocalExecutionHistory(f.history.directory));
  assert.equal((await recovered.status()).workspace.status, "connected");
  assert.equal((await recovered.status()).workspace.path, f.root);
  await recovered.disconnectWorkspace();
  assert.equal((await recovered.status()).workspace.status, "disconnected");
  await assert.rejects(recovered.read("src/hello.ts"));
});
for (const path of [
  "../outside.txt",
  "src/../../outside.txt",
  "/etc/passwd",
  "C:/Windows/system.ini",
  "\\\\server\\share",
  "src\\hello.ts",
  "src//hello.ts",
  "./src/hello.ts",
  "src/%2e%2e/outside",
  "src/hello.ts::$DATA",
  "src/NUL",
  "src/hello.ts.",
  "src/hello.ts ",
  "src/\u0000evil",
  "a/".repeat(33) + "file.ts",
])
  test(`forbidden workspace spelling rejected: ${JSON.stringify(path)}`, async (t) => {
    const f = fixture(t);
    await f.access.connectWorkspace("project");
    await assert.rejects(f.access.read(path));
    await assert.rejects(f.access.list(path));
  });
test("sensitive files and generated directories are absent from the tree and cannot be accessed directly", async (t) => {
  const f = fixture(t);
  const files = [
    ".env",
    ".npmrc",
    "secrets.json",
    "credentials.toml",
    "service-account.json",
    "appsettings.Production.json",
    "config.local.json",
    "docker-compose.yml",
    "private.key",
  ];
  for (const name of files) writeFileSync(join(f.root, name), "sensitive fixture");
  for (const name of [
    ".git",
    ".ssh",
    ".aws",
    ".state",
    "node_modules",
    "dist",
    "build",
    "coverage",
    "artifacts",
  ]) {
    mkdirSync(join(f.root, name));
    writeFileSync(join(f.root, name, "inside.ts"), "excluded");
  }
  await f.access.connectWorkspace("project");
  assert.deepEqual(
    (await f.access.list("")).entries.map((item) => item.name),
    ["src"],
  );
  for (const name of [...files, "node_modules/inside.ts", ".state/inside.ts"])
    await assert.rejects(f.access.read(name));
});
test("actual directory links and Windows junctions cannot escape an approved root or become a root", async (t) => {
  const f = fixture(t);
  const outside = join(f.base, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "outside.ts"), "not authorized");
  symlinkSync(outside, join(f.root, "jump"), process.platform === "win32" ? "junction" : "dir");
  await f.access.connectWorkspace("project");
  assert.ok(!(await f.access.list("")).entries.some((item) => item.name === "jump"));
  await assert.rejects(f.access.read("jump/outside.ts"));
  const linked = new LocalAccess(
    { workspaces: [{ id: "link", name: "Linked root", path: join(f.root, "jump") }], previews: [] },
    f.history,
  );
  await assert.rejects(linked.connectWorkspace("link"));
});
test("hard-linked source files are excluded to prevent outside aliases", async (t) => {
  const f = fixture(t);
  linkSync(join(f.root, "src", "hello.ts"), join(f.base, "alias.ts"));
  await f.access.connectWorkspace("project");
  await assert.rejects(f.access.read("src/hello.ts"));
  assert.equal((await f.access.list("src")).entries.length, 0);
});
test("changed root identity, changed approvals and unavailable folders do not silently reconnect", async (t) => {
  const f = fixture(t);
  await f.access.connectWorkspace("project");
  renameSync(f.root, join(f.base, "old-project"));
  mkdirSync(f.root);
  assert.equal((await f.access.status()).workspace.status, "unavailable");
  await assert.rejects(f.access.list(""));
  const revoked = new LocalAccess({ workspaces: [], previews: [] }, f.history);
  assert.equal((await revoked.status()).workspace.status, "approval-required");
  await f.access.connectWorkspace("project");
  assert.equal((await f.access.status()).workspace.status, "connected");
});
test("large, binary, malformed UTF-8 and unsupported file formats are rejected without partial content", async (t) => {
  const f = fixture(t);
  writeFileSync(join(f.root, "large.txt"), "x".repeat(65537));
  writeFileSync(join(f.root, "exact.txt"), "x".repeat(65536));
  writeFileSync(join(f.root, "binary.txt"), Buffer.from([1, 0, 2]));
  writeFileSync(join(f.root, "invalid.txt"), Buffer.from([255]));
  writeFileSync(join(f.root, "program.exe"), "not executable");
  await f.access.connectWorkspace("project");
  assert.equal((await f.access.read("exact.txt")).bytes, 65536);
  for (const name of ["large.txt", "binary.txt", "invalid.txt", "program.exe"])
    await assert.rejects(f.access.read(name));
});
test("source contents are redacted in memory and never persisted in selection history", async (t) => {
  const f = fixture(t);
  writeFileSync(
    join(f.root, "src", "sample.ts"),
    'const authorization = "Bearer fixture-credential-long-value";',
  );
  await f.access.connectWorkspace("project");
  const result = await f.access.read("src/sample.ts");
  assert.equal(result.redacted, true);
  assert.ok(!result.text.includes("fixture-credential-long-value"));
  assert.ok(!JSON.stringify(f.history.readRecords()).includes("const authorization"));
});
test("directory enumeration is explicitly truncated and required selection storage fails closed", async (t) => {
  const f = fixture(t);
  for (let i = 0; i < 205; i++) writeFileSync(join(f.root, `file-${i}.txt`), "fixture");
  await f.access.connectWorkspace("project");
  const listing = await f.access.list("");
  assert.equal(listing.truncated, true);
  assert.equal(listing.entries.length, 200);
  const second = fixture(t);
  second.history.record = () => {
    throw new Error("Fixture storage failed");
  };
  await assert.rejects(second.access.connectWorkspace("project"));
  assert.equal((await second.access.status()).workspace.status, "disconnected");
});
test("broad, network, hidden and unapproved roots are never granted by browser data", async (t) => {
  const f = fixture(t);
  for (const path of [parse(f.root).root, homedir(), "\\\\server\\share", join(f.root, ".git")])
    assert.throws(() =>
      validateApprovals({ workspaces: [{ id: "unsafe", name: "Unsafe", path }], previews: [] }),
    );
  await assert.rejects(f.access.connectWorkspace(f.root));
});
test("asynchronous selection storage cannot activate a workspace before required durability", async (t) => {
  const f = fixture(t);
  f.history.record = async () => {
    throw new Error("Late storage failure");
  };
  await assert.rejects(f.access.connectWorkspace("project"));
  assert.equal((await f.access.status()).workspace.status, "disconnected");
  await new Promise((resolve) => setImmediate(resolve));
});
for (const origin of [
  "http://example.com:5173",
  "http://127.0.0.2:5173",
  "http://127.1:5173",
  "http://2130706433:5173",
  "http://127.0.0.1:0",
  "http://127.0.0.1:65536",
  "http://127.0.0.1:5173/private",
  "http://user:password@127.0.0.1:5173",
  "http://127.0.0.1:5173?url=x",
  "http://127.0.0.1:5173#x",
  "file:///etc/passwd",
  "https://127.0.0.1:5173",
  "http://%31%32%37.0.0.1:5173",
  "http://evil.localhost:5173",
])
  test(`unapproved address syntax rejected: ${origin}`, () => {
    assert.throws(() => approvedOrigin(origin));
  });
async function previewServer(
  t: { after(fn: () => void | Promise<void>): void },
  behavior: "normal" | "blocked" | "redirect" | "hang" = "normal",
) {
  let calls = 0;
  const server = createServer((req, res) => {
    calls++;
    assert.equal(req.method, "HEAD");
    assert.equal(req.url, "/");
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.headers.cookie, undefined);
    if (behavior === "hang") return;
    res.writeHead(
      behavior === "redirect" ? 302 : 200,
      behavior === "blocked"
        ? { "x-frame-options": "DENY" }
        : behavior === "redirect"
          ? { location: "http://unapproved.invalid/" }
          : {},
    );
    res.end();
  });
  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error();
  const close = async () => {
    server.closeAllConnections();
    if (server.listening)
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  };
  t.after(close);
  return { origin: `http://127.0.0.1:${address.port}`, calls: () => calls, close };
}
for (const behavior of ["normal", "blocked", "redirect", "hang"] as const)
  test(`approved preview ${behavior}: bounded HEAD only, embedding and redirects remain separate`, async (t) => {
    const f = fixture(t);
    const server = await previewServer(t, behavior);
    const access = new LocalAccess(
      {
        ...f.policy,
        previews: [
          { id: "app", name: "Isolated app", workspaceId: "project", origin: server.origin },
        ],
      },
      f.history,
    );
    await access.connectWorkspace("project");
    const result = await access.connectPreview("app");
    assert.equal(
      result.preview.status,
      behavior === "redirect" ? "redirected" : behavior === "hang" ? "unavailable" : "available",
    );
    if (behavior === "blocked") assert.equal(result.preview.embedding, "blocked");
    assert.equal(server.calls(), 1);
    const restored = new LocalAccess(
      access.approvals,
      new LocalExecutionHistory(f.history.directory),
    );
    assert.equal((await restored.status()).preview.status, "unchecked");
    assert.equal(server.calls(), 1);
  });
test("preview unavailable recovery, per-workspace approvals, port exclusions and disconnects remain explicit", async (t) => {
  const f = fixture(t);
  const server = await previewServer(t);
  const access = new LocalAccess(
    {
      ...f.policy,
      workspaces: [
        ...f.policy.workspaces,
        { id: "other", name: "Other approved project", path: f.root },
      ],
      previews: [
        { id: "app", name: "Isolated app", workspaceId: "project", origin: server.origin },
      ],
    },
    f.history,
  );
  await access.connectWorkspace("other");
  await assert.rejects(access.connectPreview("app"));
  assert.equal(server.calls(), 0);
  await access.connectWorkspace("project");
  assert.equal((await access.connectPreview("app")).preview.status, "available");
  await server.close();
  assert.equal((await access.checkPreview()).preview.status, "unavailable");
  const replacement = createServer((_req, res) => {
    res.writeHead(200);
    res.end();
  });
  await new Promise<void>((resolveListen) =>
    replacement.listen(Number(new URL(server.origin).port), "127.0.0.1", resolveListen),
  );
  t.after(async () => {
    replacement.closeAllConnections();
    await new Promise<void>((resolveClose) => replacement.close(() => resolveClose()));
  });
  assert.equal((await access.checkPreview()).preview.status, "available");
  access.setOwnPort(Number(new URL(server.origin).port));
  await assert.rejects(access.checkPreview());
  assert.equal(access.frameOrigins().length, 0);
  await access.disconnectWorkspace();
  assert.equal((await access.status()).preview.status, "disconnected");
});
test("HTTP APIs reject path/url substitution and preserve same-origin/token controls and exact CSP frame origins", async (t) => {
  const f = fixture(t);
  const preview = await previewServer(t);
  const access = new LocalAccess(
    {
      ...f.policy,
      previews: [{ id: "app", name: "Test app", workspaceId: "project", origin: preview.origin }],
    },
    f.history,
  );
  const app = await startCommandServer({
    port: 0,
    controller: new CommandController({ agentMs: 1, verifierMs: 1 }),
    localAccess: access,
  });
  t.after(() => app.close());
  const response = await fetch(app.origin + "/api/session");
  const { token } = (await response.json()) as { token: string };
  assert.ok(
    response.headers.get("content-security-policy")?.includes(`frame-src ${preview.origin}`),
  );
  const post = (path: string, body: unknown, origin = app.origin) =>
    fetch(app.origin + path, {
      method: "POST",
      headers: { origin, "x-thala-token": token, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  assert.equal((await post("/api/workspace/connect", { id: "project" })).status, 200);
  assert.equal((await post("/api/workspace/read", { path: "src/hello.ts" })).status, 200);
  for (const [path, body] of [
    ["/api/workspace/read", { path: "../outside.txt" }],
    ["/api/preview/connect", { id: "app", url: "http://evil.invalid" }],
    ["/api/preview/connect", { id: "http://127.0.0.1:9222" }],
    ["/api/workspace/connect", { id: f.root }],
  ] as const)
    assert.ok((await post(path, body)).status >= 400);
  assert.equal(
    (await post("/api/workspace/read", { path: "src/hello.ts" }, preview.origin)).status,
    403,
  );
  assert.equal((await fetch(app.origin + "/api/local/status")).status, 403);
  assert.equal(preview.calls(), 0);
});
test("host policy is bounded, strict and fail-closed; no missing-file fallback for corrupt approvals", async (t) => {
  const f = fixture(t);
  assert.equal((await loadLocalApprovals(f.root)).previews.length, 0);
  mkdirSync(join(f.root, ".state"));
  writeFileSync(
    join(f.root, ".state", "local-access.json"),
    '{"secret":"fixture-credential" broken',
  );
  await assert.rejects(
    loadLocalApprovals(f.root),
    (error) =>
      error instanceof Error &&
      /policy is invalid/.test(error.message) &&
      !error.message.includes("fixture-credential"),
  );
  writeFileSync(join(f.root, ".state", "local-access.json"), "x".repeat(16385));
  await assert.rejects(loadLocalApprovals(f.root));
});

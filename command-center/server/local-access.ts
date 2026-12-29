import { constants } from "node:fs";
import { lstat, realpath, open, opendir, rename, unlink } from "node:fs/promises";
import { basename, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { request } from "node:http";
import { LocalExecutionHistory } from "../../dist/src/history.js";
import { strictJson } from "../../dist/src/deterministic.js";
import type {
  LocalApprovals,
  LocalStatus,
  PreviewApproval,
  WorkspaceApproval,
  WorkspaceFile,
  WorkspaceListing,
} from "./local-contracts.js";
const bytesLimit = 65536;
const hiddenOrGenerated = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  "artifacts",
  "vendor",
  "target",
  "__pycache__",
  "venv",
  "env",
  "logs",
  "tmp",
  "temp",
  "bin",
  "obj",
]);
const extensions = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "json",
  "md",
  "txt",
  "html",
  "css",
  "scss",
  "svg",
  "xml",
  "py",
  "rs",
  "go",
  "java",
  "c",
  "h",
  "cpp",
  "hpp",
  "sql",
  "sh",
  "ps1",
  "toml",
  "yaml",
  "yml",
]);
const signature = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const key = (path: string) => (process.platform === "win32" ? path.toLowerCase() : path);
function nameAllowed(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    !!name &&
    name !== "." &&
    name !== ".." &&
    !name.startsWith(".") &&
    !/[\\/:%\x00-\x1f\x7f]/.test(name) &&
    !/[. ]$/.test(name) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) &&
    !hiddenOrGenerated.has(lower) &&
    !/(?:^|[-_.])(secrets?|credentials?|password|tokens?|private[-_]?key|api[-_]?key|access[-_]?key|service[-_]?account(?:[-_]?key)?)(?:[-_.]|$)/i.test(
      name,
    ) &&
    !/\.(pem|key|p12|pfx|jks|keystore|crt|cer|db|sqlite|ini|properties)$/i.test(name) &&
    !/^(auth\.(json|ya?ml|toml)|appsettings(?:\..+)?\.json|config(?:\..+)?\.(json|ya?ml|toml)|settings(?:\..+)?\.json|application(?:[-.].+)?\.ya?ml|(?:docker-)?compose(?:\..+)?\.ya?ml|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i.test(
      name,
    )
  );
}
function supported(name: string): boolean {
  return extensions.has(name.split(".").at(-1)!.toLowerCase());
}
function parts(path: unknown): string[] {
  if (typeof path !== "string" || path.length > 2048)
    throw new Error("Invalid relative workspace path");
  if (path === "") return [];
  const result = path.split("/");
  if (result.length > 32 || result.some((item) => !nameAllowed(item)))
    throw new Error("Forbidden workspace path");
  return result;
}
function checkedRoot(path: unknown): string {
  if (
    typeof path !== "string" ||
    !isAbsolute(path) ||
    /^(\\\\|\/\/)/.test(path) ||
    path.includes("\0")
  )
    throw new Error("Approve an absolute local project directory");
  const resolved = resolve(path);
  if (
    key(resolved) === key(parse(resolved).root) ||
    key(resolved) === key(resolve(homedir())) ||
    !nameAllowed(basename(resolved))
  )
    throw new Error("Broad or sensitive root is not permitted");
  if (resolved.split(/[\\/]/).some((item) => item.startsWith(".")))
    throw new Error("Hidden ancestor is not permitted");
  return resolved;
}
export function approvedOrigin(value: unknown): string {
  if (typeof value !== "string") throw new Error("Invalid preview origin");
  const match = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):([1-9][0-9]{0,4})\/?$/.exec(value);
  if (!match || Number(match[2]) > 65535)
    throw new Error("Approve an exact HTTP localhost origin with explicit port");
  return new URL(value).origin;
}
export function validateApprovals(value: unknown): LocalApprovals {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Object.values(Object.getOwnPropertyDescriptors(value)).some((item) => !("value" in item)) ||
    Object.keys(value).sort().join(",") !== "previews,workspaces"
  )
    throw new Error("Invalid local approval policy");
  const data = value as LocalApprovals;
  if (
    !Array.isArray(data.workspaces) ||
    data.workspaces.length > 8 ||
    !Array.isArray(data.previews) ||
    data.previews.length > 8
  )
    throw new Error("Invalid approval catalog");
  const seen = new Set<string>();
  const check = (item: WorkspaceApproval | PreviewApproval, fields: string[]) => {
    if (
      !item ||
      typeof item !== "object" ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(item)) ||
      Object.values(Object.getOwnPropertyDescriptors(item)).some(
        (descriptor) => !("value" in descriptor),
      ) ||
      Object.keys(item).sort().join(",") !== fields.sort().join(",") ||
      !/^[a-z][a-z0-9-]{0,47}$/.test(item.id) ||
      seen.has(item.id) ||
      typeof item.name !== "string" ||
      !item.name.trim() ||
      item.name.length > 80
    )
      throw new Error("Invalid approval entry");
    seen.add(item.id);
  };
  const workspaces = Object.freeze(
    data.workspaces.map((item) => {
      check(item, ["id", "name", "path"]);
      return Object.freeze({ ...item, path: checkedRoot(item.path) });
    }),
  );
  return Object.freeze({
    workspaces,
    previews: Object.freeze(
      data.previews.map((item) => {
        check(item, ["id", "name", "workspaceId", "origin"]);
        if (!workspaces.some((root) => root.id === item.workspaceId))
          throw new Error("Preview requires an approved workspace");
        return Object.freeze({ ...item, origin: approvedOrigin(item.origin) });
      }),
    ),
  });
}
/** Host-only file. No browser route can read/write this policy or nominate new roots/origins. */
export async function loadLocalApprovals(repository: string): Promise<LocalApprovals> {
  const path = join(repository, ".state", "local-access.json");
  try {
    await chain(path);
    const stat = await lstat(path);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > 16384)
      throw new Error("Invalid local policy file");
    const handle = await open(path, constants.O_RDONLY);
    try {
      const buffer = Buffer.alloc(16385);
      let length = 0;
      while (length < buffer.length) {
        const read = await handle.read(buffer, length, buffer.length - length, length);
        if (!read.bytesRead) break;
        length += read.bytesRead;
      }
      if (length > 16384) throw new Error("Policy exceeds limit");
      return validateApprovals(
        strictJson(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, length))),
      );
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT"))
      throw new Error("Local approval policy is invalid or unavailable; inspect it locally");
    return validateApprovals({
      workspaces: [{ id: "thala", name: "THALA repository", path: repository }],
      previews: [],
    });
  }
}
interface Selection {
  id: string;
  fingerprint: string;
}
interface SelectionRecord {
  revision: number;
  workspace: Selection | null;
  preview: Selection | null;
}
async function chain(path: string): Promise<void> {
  const root = parse(path).root;
  let current = root;
  for (const component of relative(root, path).split(sep).filter(Boolean)) {
    current = join(current, component);
    const stat = await lstat(current);
    if (stat.isSymbolicLink()) throw new Error("Symbolic links and junctions are forbidden");
  }
}
async function rootIdentity(root: WorkspaceApproval): Promise<string> {
  await chain(root.path);
  const stat = await lstat(root.path, { bigint: true });
  if (!stat.isDirectory() || key(await realpath(root.path)) !== key(root.path))
    throw new Error("Workspace root changed");
  return signature([key(root.path), String(stat.dev), String(stat.ino)]);
}
export class LocalAccess {
  readonly approvals: LocalApprovals;
  private selection: SelectionRecord = { revision: 0, workspace: null, preview: null };
  private previewState: LocalStatus["preview"] = {
    id: null,
    origin: null,
    status: "disconnected",
    embedding: "unknown",
  };
  private ownPort: number | undefined;
  private generation = 0;
  private reads = 0;
  private probes = 0;
  constructor(
    approvals: LocalApprovals,
    private readonly history: LocalExecutionHistory,
  ) {
    this.approvals = validateApprovals(approvals);
    const records = history
      .readRecords()
      .filter((item) => item.kind === "local.selection")
      .sort(
        (a, b) => (a.payload as SelectionRecord).revision - (b.payload as SelectionRecord).revision,
      );
    for (const record of records) {
      const value = record.payload as SelectionRecord;
      if (
        record.redacted ||
        !value ||
        value.revision !== this.selection.revision + 1 ||
        [value.workspace, value.preview].some(
          (item) =>
            item !== null &&
            (!item || typeof item.id !== "string" || !/^[a-f0-9]{64}$/.test(item.fingerprint)),
        )
      )
        throw new Error("Local selection requires reconciliation");
      this.selection = value;
    }
  }
  setOwnPort(port: number): void {
    this.ownPort = port;
  }
  frameOrigins(): string[] {
    return this.approvals.previews
      .filter((item) => Number(new URL(item.origin).port || 80) !== this.ownPort)
      .map((item) => item.origin);
  }
  private persist(workspace: Selection | null, preview: Selection | null): void {
    const value = { revision: this.selection.revision + 1, workspace, preview };
    const stored: unknown = this.history.record("local.selection", { runId: randomUUID() }, value);
    if (stored !== undefined) {
      if (stored instanceof Promise) void stored.catch(() => {});
      throw new Error("Selection storage must complete synchronously");
    }
    this.selection = value;
  }
  private async workspaceRoot(): Promise<WorkspaceApproval> {
    const selected = this.selection.workspace;
    const root = this.approvals.workspaces.find((item) => item.id === selected?.id);
    if (!root || !selected || (await rootIdentity(root)) !== selected.fingerprint)
      throw new Error("Workspace disconnected, unavailable, or approval changed");
    return root;
  }
  async status(): Promise<LocalStatus> {
    const selected = this.selection.workspace;
    const root = this.approvals.workspaces.find((item) => item.id === selected?.id);
    let status: LocalStatus["workspace"]["status"] = selected
      ? root
        ? "unavailable"
        : "approval-required"
      : "disconnected";
    if (root) {
      try {
        await this.workspaceRoot();
        status = "connected";
      } catch {
        /* No empty-directory fallback. */
      }
    }
    const preview = this.selection.preview;
    const approved = this.approvals.previews.find((item) => item.id === preview?.id);
    if (
      preview &&
      (!approved ||
        approved.workspaceId !== selected?.id ||
        status !== "connected" ||
        signature([approved.workspaceId, approved.origin]) !== preview.fingerprint ||
        !this.frameOrigins().includes(approved.origin))
    )
      this.previewState = {
        id: preview.id,
        origin: approved?.origin ?? null,
        status: "approval-required",
        embedding: "unknown",
      };
    else if (preview && this.previewState.id !== preview.id)
      this.previewState = {
        id: preview.id,
        origin: approved!.origin,
        status: "unchecked",
        embedding: "unknown",
      };
    return {
      workspaces: structuredClone(this.approvals.workspaces),
      previews: structuredClone(
        this.approvals.previews.filter((item) => this.frameOrigins().includes(item.origin)),
      ),
      workspace: { id: selected?.id ?? null, path: root?.path ?? null, status },
      preview: { ...this.previewState },
    };
  }
  async connectWorkspace(id: unknown): Promise<LocalStatus> {
    const root = this.approvals.workspaces.find((item) => item.id === id);
    if (!root) throw new Error("Workspace is not approved");
    const fingerprint = await rootIdentity(root);
    const same =
      this.selection.workspace?.id === root.id &&
      this.selection.workspace.fingerprint === fingerprint;
    this.persist({ id: root.id, fingerprint }, same ? this.selection.preview : null);
    if (!same) {
      this.generation++;
      this.previewState = { id: null, origin: null, status: "disconnected", embedding: "unknown" };
    }
    return this.status();
  }
  private async checkedPath(
    path: unknown,
  ): Promise<{ root: WorkspaceApproval; path: string; relative: string }> {
    const components = parts(path);
    const root = await this.workspaceRoot();
    const target = join(root.path, ...components);
    const inside = relative(root.path, target);
    if (inside.startsWith(".." + sep) || inside === ".." || isAbsolute(inside))
      throw new Error("Workspace boundary violation");
    await chain(target);
    if (key(await realpath(target)) !== key(target))
      throw new Error("Workspace link boundary violation");
    return { root, path: target, relative: components.join("/") };
  }
  private async bounded<T>(action: () => Promise<T>): Promise<T> {
    if (this.reads >= 4) throw new Error("Workspace is busy");
    this.reads++;
    try {
      return await action();
    } finally {
      this.reads--;
    }
  }
  async list(path: unknown): Promise<WorkspaceListing> {
    return this.bounded(async () => {
      const checked = await this.checkedPath(path);
      const before = await lstat(checked.path, { bigint: true });
      if (!before.isDirectory()) throw new Error("Expected directory");
      const directory = await opendir(checked.path);
      const entries: WorkspaceListing["entries"][number][] = [];
      let scanned = 0,
        truncated = false;
      try {
        for await (const item of directory) {
          if (++scanned > 512 || entries.length >= 200) {
            truncated = true;
            break;
          }
          if (!nameAllowed(item.name) || item.isSymbolicLink()) continue;
          const child = join(checked.path, item.name);
          const stat = await lstat(child, { bigint: true });
          if (
            stat.isSymbolicLink() ||
            (!stat.isFile() && !stat.isDirectory()) ||
            (stat.isFile() && stat.nlink !== 1n)
          )
            continue;
          entries.push({
            name: item.name,
            path: [...parts(path), item.name].join("/"),
            kind: stat.isDirectory() ? "directory" : "file",
            supported: stat.isFile() && supported(item.name) && stat.size <= BigInt(bytesLimit),
          });
        }
      } finally {
        await directory.close().catch(() => {});
      }
      const afterPath = await this.checkedPath(path);
      const after = await lstat(checked.path, { bigint: true });
      if (
        afterPath.root.id !== checked.root.id ||
        key(afterPath.path) !== key(checked.path) ||
        before.dev !== after.dev ||
        before.ino !== after.ino
      )
        throw new Error("Directory or selection changed during listing");
      return {
        path: checked.relative,
        entries: entries.sort(
          (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
        ),
        truncated,
      };
    });
  }
  async read(path: unknown): Promise<WorkspaceFile> {
    return this.bounded(async () => {
      const checked = await this.checkedPath(path);
      if (!checked.relative || !supported(basename(checked.path)))
        throw new Error("Unsupported text file");
      const before = await lstat(checked.path, { bigint: true });
      if (!before.isFile() || before.nlink !== 1n || before.size > BigInt(bytesLimit))
        throw new Error("File is not a bounded regular text file");
      const flags =
        constants.O_RDONLY |
        (process.platform === "win32" ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const handle = await open(checked.path, flags);
      try {
        const opened = await handle.stat({ bigint: true });
        if (
          !opened.isFile() ||
          opened.nlink !== 1n ||
          opened.dev !== before.dev ||
          opened.ino !== before.ino ||
          opened.size > BigInt(bytesLimit)
        )
          throw new Error("File identity changed");
        const buffer = Buffer.alloc(bytesLimit + 1);
        let length = 0;
        while (length < buffer.length) {
          const chunk = await handle.read(buffer, length, buffer.length - length, length);
          if (!chunk.bytesRead) break;
          length += chunk.bytesRead;
        }
        if (length > bytesLimit || buffer.subarray(0, length).includes(0))
          throw new Error("Unsupported or oversized file");
        const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, length));
        const afterPath = await this.checkedPath(path);
        const after = await lstat(checked.path, { bigint: true });
        const final = await handle.stat({ bigint: true });
        if (
          afterPath.root.id !== checked.root.id ||
          key(afterPath.path) !== key(checked.path) ||
          after.dev !== opened.dev ||
          after.ino !== opened.ino ||
          final.nlink !== 1n ||
          final.size !== opened.size ||
          final.mtimeNs !== opened.mtimeNs
        )
          throw new Error("File or selection changed during read");
        const clean = this.history.sanitize(text);
        return {
          path: checked.relative,
          text: clean.value,
          bytes: length,
          redacted: clean.redacted,
        };
      } finally {
        await handle.close();
      }
    });
  }
  private previewApproval(id: unknown): PreviewApproval {
    const approved = this.approvals.previews.find((item) => item.id === id);
    if (
      !approved ||
      approved.workspaceId !== this.selection.workspace?.id ||
      !this.frameOrigins().includes(approved.origin)
    )
      throw new Error("Preview is not approved for this workspace");
    return approved;
  }
  async connectPreview(id: unknown): Promise<LocalStatus> {
    await this.workspaceRoot();
    const approved = this.previewApproval(id);
    this.persist(this.selection.workspace, {
      id: approved.id,
      fingerprint: signature([approved.workspaceId, approved.origin]),
    });
    return this.checkPreview();
  }
  async checkPreview(): Promise<LocalStatus> {
    await this.workspaceRoot();
    const approved = this.previewApproval(this.selection.preview?.id);
    if (
      signature([approved.workspaceId, approved.origin]) !== this.selection.preview?.fingerprint ||
      this.probes >= 2
    )
      throw new Error("Preview approval changed or probe limit reached");
    const generation = ++this.generation;
    this.probes++;
    try {
      const result = await probe(approved);
      if (generation === this.generation) this.previewState = result;
    } finally {
      this.probes--;
    }
    return this.status();
  }
  async disconnectWorkspace(): Promise<LocalStatus> {
    this.persist(null, null);
    this.generation++;
    this.previewState = { id: null, origin: null, status: "disconnected", embedding: "unknown" };
    return this.status();
  }
  async disconnectPreview(): Promise<LocalStatus> {
    this.persist(this.selection.workspace, null);
    this.generation++;
    this.previewState = { id: null, origin: null, status: "disconnected", embedding: "unknown" };
    return this.status();
  }
  /** Host service boundary, never exposed as a client-supplied absolute path. */
  async changeSnapshot(path: string) {
    const components = parts(path);
    if (!components.length || !supported(components.at(-1)!))
      throw new Error("Unsupported change target");
    const parent = await this.checkedPath(components.slice(0, -1).join("/"));
    if (!(await lstat(parent.path)).isDirectory()) throw new Error("Parent directory required");
    const absolute = join(parent.path, components.at(-1)!);
    let text: string | null = null,
      mode = 0o600,
      identity: string | null = null;
    try {
      const stat = await lstat(absolute, { bigint: true });
      mode = Number(stat.mode) & 0o777;
      const file = await this.read(path);
      if (file.redacted || file.bytes !== Buffer.byteLength(file.text))
        throw new Error("Sensitive or normalized target cannot be changed");
      text = file.text;
      const after = await lstat(absolute, { bigint: true });
      if (
        stat.dev !== after.dev ||
        stat.ino !== after.ino ||
        stat.mtimeNs !== after.mtimeNs ||
        stat.mode !== after.mode
      )
        throw new Error("File changed during snapshot");
      identity = signature([
        String(after.dev),
        String(after.ino),
        String(after.mtimeNs),
        String(after.size),
        String(after.mode),
      ]);
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT"))
        throw error;
    }
    return {
      workspaceId: parent.root.id,
      fingerprint: await rootIdentity(parent.root),
      path,
      absolute,
      text,
      mode,
      identity,
      version: text === null ? null : createHash("sha256").update(Buffer.from(text)).digest("hex"),
    };
  }
  async writeChange(
    expected: Awaited<ReturnType<LocalAccess["changeSnapshot"]>>,
    content: string,
  ): Promise<void> {
    const fresh = await this.changeSnapshot(expected.path);
    if (
      fresh.workspaceId !== expected.workspaceId ||
      fresh.fingerprint !== expected.fingerprint ||
      fresh.version !== expected.version ||
      fresh.identity !== expected.identity ||
      fresh.absolute !== expected.absolute
    )
      throw new Error("Stale change target");
    // Temp bytes are never agent-selected paths. No rollback: it could overwrite newer human work.
    const temporary = join(resolve(fresh.absolute, ".."), `.thala-change-${randomUUID()}`);
    let created = false;
    try {
      const handle = await open(temporary, "wx", fresh.mode);
      created = true;
      try {
        await handle.writeFile(content, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      const final = await this.changeSnapshot(expected.path);
      if (
        final.fingerprint !== expected.fingerprint ||
        final.version !== expected.version ||
        final.identity !== expected.identity ||
        final.absolute !== expected.absolute
      )
        throw new Error("Target changed before replacement");
      if (expected.version === null) {
        // Exclusive create prevents overwriting a file which appeared after review.
        const target = await open(fresh.absolute, "wx", fresh.mode);
        try {
          await target.writeFile(content, "utf8");
          await target.sync();
        } finally {
          await target.close();
        }
      } else await rename(temporary, fresh.absolute);
    } finally {
      if (created) await unlink(temporary).catch(() => {});
    }
  }
  async gitRoot(): Promise<string> {
    const root = (await this.workspaceRoot()).path;
    const metadata = join(root, ".git");
    await chain(metadata);
    if (!(await lstat(metadata)).isDirectory())
      throw new Error("Git metadata must be a local directory");
    for (const name of ["commondir", "gitdir", "objects/info/alternates"]) {
      try {
        await lstat(join(metadata, name));
        throw new Error("Indirect Git metadata is unsupported");
      } catch (error) {
        if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT"))
          throw error;
      }
    }
    for (const name of ["config", "HEAD", "index", "objects", "refs", "objects/info"]) {
      try {
        await chain(join(metadata, name));
      } catch (error) {
        if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT"))
          throw error;
      }
    }
    return root;
  }
  async repositoryIdentity(): Promise<string> {
    return rootIdentity(await this.workspaceRoot());
  }
}
function probe(approved: PreviewApproval): Promise<LocalStatus["preview"]> {
  const url = new URL(approved.origin);
  const base = { id: approved.id, origin: approved.origin, embedding: "unknown" as const };
  return new Promise((resolveProbe) => {
    let settled = false;
    const finish = (value: LocalStatus["preview"]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveProbe(value);
    };
    const req = request(
      {
        protocol: "http:",
        hostname: url.hostname === "[::1]" ? "::1" : "127.0.0.1",
        port: Number(url.port || 80),
        path: "/",
        method: "HEAD",
        agent: false,
        maxHeaderSize: 8192,
        headers: { host: url.host, connection: "close" },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const xfo = res.headers["x-frame-options"];
        const csp = res.headers["content-security-policy"];
        const embedding =
          (typeof xfo === "string" && /deny|sameorigin/i.test(xfo)) ||
          (typeof csp === "string" && /frame-ancestors\s+['"]none['"]/i.test(csp))
            ? "blocked"
            : typeof csp === "string" && /frame-ancestors/i.test(csp)
              ? "policy-controlled"
              : "unknown";
        finish({
          ...base,
          httpStatus: status,
          status:
            status >= 200 && status < 300
              ? "available"
              : status >= 300 && status < 400
                ? "redirected"
                : "unavailable",
          embedding,
        });
        res.destroy();
        req.destroy();
      },
    );
    const timer = setTimeout(() => {
      finish({ ...base, status: "unavailable" });
      req.destroy();
    }, 1500);
    req.once("error", () => finish({ ...base, status: "unavailable" }));
    req.end();
  });
}

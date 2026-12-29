import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
} from "node:fs";
import { basename, isAbsolute, join, parse, relative, resolve } from "node:path";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
export interface FileEvidenceSource {
  readonly id: string;
  readonly approvedRoot: string;
  readonly path: string;
  readonly kind: "file-text" | "file-exists";
  readonly freshness: "snapshot" | "changed-after-dispatch";
  readonly validity: "task" | "run";
  readonly maxBytes: number;
  readonly maxAgeMs: number;
}
export interface FileObservation {
  readonly value: string | undefined;
  readonly version: string;
  readonly sampledAt: number;
}
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const equalPath = (a: string, b: string) =>
  process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
const generated = new Set([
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
function allowedName(name: string): boolean {
  return (
    !!name &&
    !name.startsWith(".") &&
    !/[\\/:%\x00-\x1f\x7f]/.test(name) &&
    !/[. ]$/.test(name) &&
    !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(name) &&
    !generated.has(name.toLowerCase()) &&
    !/(?:^|[-_.])(secrets?|credentials?|password|tokens?|private[-_]?key|api[-_]?key|access[-_]?key|service[-_]?account(?:[-_]?key)?)(?:[-_.]|$)/i.test(
      name,
    ) &&
    !/\.(pem|key|p12|pfx|jks|keystore|crt|cer|db|sqlite|ini|properties)$/i.test(name) &&
    !/^(auth\.(json|ya?ml|toml)|appsettings(?:\..+)?\.json|config(?:\..+)?\.(json|ya?ml|toml)|settings(?:\..+)?\.json|application(?:[-.].+)?\.ya?ml|(?:docker-)?compose(?:\..+)?\.ya?ml|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i.test(
      name,
    )
  );
}
export function plain(value: unknown, fields: readonly string[]): void {
  if (
    !value ||
    typeof value !== "object" ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Object.values(Object.getOwnPropertyDescriptors(value)).some((d) => !("value" in d)) ||
    Object.keys(value).some((k) => !fields.includes(k))
  )
    throw new Error("Unsupported host configuration or authority field");
}
function version(stat: NonNullable<ReturnType<typeof lstatSync>>): string {
  return [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(":");
}
/** Narrow host-owned reader, not a candidate-supplied observation callback or OS sandbox. */
export class FileEvidenceReader {
  readonly source: FileEvidenceSource;
  private readonly rootIdentity: string;
  constructor(source: FileEvidenceSource) {
    plain(source, [
      "id",
      "approvedRoot",
      "path",
      "kind",
      "freshness",
      "validity",
      "maxBytes",
      "maxAgeMs",
    ]);
    if (
      typeof source.id !== "string" ||
      !/^[A-Za-z0-9_.-]{1,80}$/.test(source.id) ||
      typeof source.approvedRoot !== "string" ||
      !isAbsolute(source.approvedRoot) ||
      typeof source.path !== "string" ||
      !source.path ||
      source.path.length > 512 ||
      /[\\:\x00-\x1f]/.test(source.path) ||
      isAbsolute(source.path) ||
      source.path
        .split("/")
        .some(
          (p) =>
            !p ||
            p === "." ||
            p === ".." ||
            /[. ]$/.test(p) ||
            /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p) ||
            /^(?:\.git|\.state|\.codex|\.aws|\.azure|node_modules|credentials.*|secrets.*|\.env.*)$/i.test(
              p,
            ) ||
            /\.(?:key|pem|pfx|p12)$/i.test(p),
        ) ||
      !["file-text", "file-exists"].includes(source.kind) ||
      !["snapshot", "changed-after-dispatch"].includes(source.freshness) ||
      !Number.isInteger(source.maxBytes) ||
      source.maxBytes < 1 ||
      source.maxBytes > 131072 ||
      !Number.isInteger(source.maxAgeMs) ||
      source.maxAgeMs < 1 ||
      source.maxAgeMs > 60000
    )
      throw new Error("Invalid approved file evidence source");
    if (!["task", "run"].includes(source.validity))
      throw new Error("Explicit evidence validity required");
    const root = resolve(source.approvedRoot),
      stat = lstatSync(root);
    if (
      !allowedName(basename(root)) ||
      equalPath(root, parse(root).root) ||
      equalPath(root, resolve(homedir())) ||
      /^(\\\\|\/\/)/.test(root) ||
      root.split(/[\\/]/).some((p) => p.startsWith(".")) ||
      source.path.split("/").some((p) => !allowedName(p)) ||
      source.maxBytes > 65536
    )
      throw new Error("Broad roots or sensitive/generated evidence paths are forbidden");
    if (!stat.isDirectory() || stat.isSymbolicLink() || !equalPath(realpathSync(root), root))
      throw new Error("Evidence root must be an approved canonical directory");
    this.rootIdentity = `${stat.dev}:${stat.ino}`;
    this.source = Object.freeze({ ...source, approvedRoot: root });
  }
  capture(): FileObservation {
    const { approvedRoot, path, maxBytes, kind } = this.source;
    const rootStat = lstatSync(approvedRoot);
    if (
      rootStat.isSymbolicLink() ||
      !rootStat.isDirectory() ||
      `${rootStat.dev}:${rootStat.ino}` !== this.rootIdentity ||
      !equalPath(realpathSync(approvedRoot), approvedRoot)
    )
      throw new Error("Approved evidence root changed");
    let target = approvedRoot;
    const parts = path.split("/");
    for (let i = 0; i < parts.length; i++) {
      target = join(target, parts[i]!);
      let stat: NonNullable<ReturnType<typeof lstatSync>>;
      try {
        stat = lstatSync(target);
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
          return Object.freeze({
            value: kind === "file-exists" ? "false" : undefined,
            version: hash("absent"),
            sampledAt: performance.now(),
          });
        throw error;
      }
      if (stat.isSymbolicLink() || (i < parts.length - 1 && !stat.isDirectory()))
        throw new Error("Evidence links and non-directory parents are forbidden");
      const rel = relative(approvedRoot, realpathSync(target));
      if (isAbsolute(rel) || rel === ".." || rel.startsWith("../") || rel.startsWith("..\\"))
        throw new Error("Evidence escaped the approved root");
    }
    const before = lstatSync(target);
    if (!before.isFile() || before.nlink !== 1 || before.size > maxBytes)
      throw new Error("Evidence must be a bounded regular file without hard links");
    const fd = openSync(
      target,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    try {
      const opened = fstatSync(fd);
      if (!opened.isFile() || version(opened) !== version(before))
        throw new Error("Evidence changed before opening");
      const bytes = Buffer.alloc(maxBytes + 1);
      let size = 0;
      while (size < bytes.length) {
        const n = readSync(fd, bytes, size, bytes.length - size, null);
        if (!n) break;
        size += n;
      }
      if (size > maxBytes) throw new Error("Evidence exceeds the read limit");
      const after = lstatSync(target);
      if (
        after.isSymbolicLink() ||
        version(after) !== version(opened) ||
        version(fstatSync(fd)) !== version(opened) ||
        !equalPath(realpathSync(target), target)
      )
        throw new Error("Evidence changed during observation");
      const content = bytes.subarray(0, size);
      const text = new TextDecoder("utf-8", { fatal: true }).decode(content);
      if (text.includes("\0")) throw new Error("Binary evidence is unsupported");
      return Object.freeze({
        value: kind === "file-exists" ? "true" : text,
        version: hash(version(after) + ":" + hash(content)),
        sampledAt: performance.now(),
      });
    } finally {
      closeSync(fd);
    }
  }
}

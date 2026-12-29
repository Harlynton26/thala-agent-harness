import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readdir, rename, unlink } from "node:fs/promises";
import { join, isAbsolute } from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { LocalExecutionHistory } from "../../dist/src/history.js";
import { SubprocessExecutor } from "../../dist/src/subprocess.js";
import type { ProcessExecution } from "../../dist/src/types.js";
import { LocalAccess } from "./local-access.js";
import { branchAllowed, emptyGitPolicy, githubUrl, validateGitPolicy } from "./git-policy.js";
import type {
  GitAction,
  GitActionView,
  GitFile,
  GitPolicy,
  GitRemote,
  GitState,
} from "./git-contracts.js";
const hash = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
const digest = (data: unknown) => hash(JSON.stringify(data));
const objectId = (value: string) => /^[a-f0-9]{40,64}$/.test(value);
const empty = (reason: string, workspaceId: string | null): GitState => ({
  available: false,
  reason,
  workspaceId,
  fingerprint: "",
  branch: null,
  head: null,
  files: [],
  remotes: [],
  stagedDiff: "",
  blockedStaged: 0,
  omitted: 0,
  localActions: false,
  author: null,
  reconciliationRequired: false,
});
type Context = { root: string; index: Buffer | null; state: GitState };
/** Programmatic test-only transport. Never accepted by loadGitPolicy or any HTTP request. */
export interface BareFixtureDestination {
  workspaceId: string;
  remote: string;
  path: string;
  branch: string;
}
export class GitService {
  private busy = false;
  private active = 0;
  private readonly scope = new AsyncLocalStorage<AbortSignal>();
  private readonly policy: GitPolicy;
  private readonly hooks: string;
  constructor(
    private readonly access: LocalAccess,
    private readonly history: LocalExecutionHistory,
    private readonly executable: string | undefined,
    policy: GitPolicy = emptyGitPolicy,
    private readonly fixtures: readonly BareFixtureDestination[] = [],
  ) {
    this.policy = validateGitPolicy(policy);
    if (history.sanitize(this.policy).redacted) throw new Error("Sensitive Git policy rejected");
    if (fixtures.some((item) => !isAbsolute(item.path) || !branchAllowed(item.branch)))
      throw new Error("Invalid isolated bare fixture");
    this.hooks = join(history.directory, "git-hooks-disabled");
  }
  private async budget<T>(milliseconds: number, operation: () => Promise<T>): Promise<T> {
    if (this.active >= 2) throw new Error("Git service busy");
    this.active++;
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(new Error("Git action deadline")), milliseconds);
    try {
      return await this.scope.run(control.signal, operation);
    } finally {
      clearTimeout(timer);
      this.active--;
    }
  }
  private async boundedFile(path: string, limit = 1048576): Promise<Buffer | null> {
    try {
      const stat = await lstat(path);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > limit)
        throw new Error("Unsupported Git metadata");
      const file = await open(path, "r");
      try {
        const bytes = Buffer.alloc(limit + 1);
        let count = 0;
        while (count < bytes.length) {
          const next = await file.read(bytes, count, bytes.length - count, count);
          if (!next.bytesRead) break;
          count += next.bytesRead;
        }
        if (count > limit) throw new Error("Git metadata limit");
        return bytes.subarray(0, count);
      } finally {
        await file.close();
      }
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
        return null;
      throw error;
    }
  }
  private async run(
    root: string,
    args: string[],
    options: {
      stdin?: string;
      index?: string;
      push?: boolean;
      fixture?: boolean;
      identity?: { name: string; email: string };
    } = {},
  ): Promise<ProcessExecution> {
    if (!this.executable) throw new Error("Host Git is not configured");
    await mkdir(this.hooks, { recursive: true, mode: 0o700 });
    if ((await lstat(this.hooks)).isSymbolicLink() || (await readdir(this.hooks)).length)
      throw new Error("Disabled hook directory requires host review");
    const environment: Record<string, string> = {
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
      GIT_TERMINAL_PROMPT: "0",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_LITERAL_PATHSPECS: "1",
      GCM_INTERACTIVE: "Never",
    };
    if (options.index) environment.GIT_INDEX_FILE = options.index;
    if (options.identity)
      Object.assign(environment, {
        GIT_AUTHOR_NAME: options.identity.name,
        GIT_AUTHOR_EMAIL: options.identity.email,
        GIT_COMMITTER_NAME: options.identity.name,
        GIT_COMMITTER_EMAIL: options.identity.email,
      });
    const prefix = [
      "--no-pager",
      "--no-lazy-fetch",
      "--no-replace-objects",
      `--git-dir=${join(root, ".git")}`,
      `--work-tree=${root}`,
      "-c",
      `core.hooksPath=${this.hooks}`,
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.askPass=",
      "-c",
      "diff.external=",
      "-c",
      "diff.autoRefreshIndex=false",
      "-c",
      "commit.gpgSign=false",
      "-c",
      "push.gpgSign=false",
      "-c",
      "credential.helper=",
      "-c",
      "credential.interactive=false",
      "-c",
      "http.followRedirects=false",
      "-c",
      "protocol.allow=never",
      "-c",
      `protocol.${options.fixture ? "file" : "https"}.allow=always`,
    ];
    if (options.push && !options.fixture) {
      const helper = this.policy.credentialHelper;
      if (!helper || !(await lstat(helper)).isFile() || (await lstat(helper)).isSymbolicLink())
        throw new Error("Host authentication helper unavailable");
      prefix.push("-c", `credential.helper=${helper}`, "-c", "credential.useHttpPath=true");
    }
    return new SubprocessExecutor({
      executable: this.executable,
      workingDirectory: root,
      approvedWorkingDirectories: [root],
      environment,
      inheritEnvironment:
        options.push && !options.fixture
          ? [
              "SYSTEMROOT",
              "WINDIR",
              "TEMP",
              "TMP",
              "USERPROFILE",
              "HOME",
              "LOCALAPPDATA",
              "APPDATA",
            ]
          : ["SYSTEMROOT", "WINDIR", "TEMP", "TMP"],
      timeoutMs: options.push ? 30000 : 5000,
      maxStdoutBytes: 65536,
      maxStderrBytes: 4096,
      maxInputBytes: 262144,
    }).execute({
      args: [...prefix, ...args],
      ...(this.scope.getStore() ? { signal: this.scope.getStore()! } : {}),
      ...(options.stdin === undefined ? {} : { stdin: options.stdin }),
    });
  }
  private async text(
    root: string,
    args: string[],
    options: Parameters<GitService["run"]>[2] = {},
  ): Promise<string> {
    const result = await this.run(root, args, options);
    if (result.status === "timed_out" || this.scope.getStore()?.aborted)
      throw new Error("Git inspection deadline");
    if (result.status !== "succeeded" || result.exitCode !== 0 || result.stdout.includes("\uFFFD"))
      throw new Error("Git operation failed, exceeded bounds, or needs reconciliation");
    return result.stdout;
  }
  private async guard(root: string): Promise<void> {
    const config = await this.run(root, [
      "config",
      "--local",
      "--no-includes",
      "--get-regexp",
      "^(include|includeif\\..*)\\.path$|^filter\\.|^url\\.|^http\\.|^credential\\.|^trace2\\.|^core\\.(sshcommand|gitproxy|attributesfile|splitindex)$|^remote\\..*\\.(receivepack|uploadpack|proxy|mirror|push)$|^extensions\\.",
    ]);
    if (config.status !== "nonzero_exit" || config.exitCode !== 1)
      throw new Error("Repository configuration requires host review");
    for (const name of [
      "MERGE_HEAD",
      "CHERRY_PICK_HEAD",
      "REVERT_HEAD",
      "rebase-merge",
      "rebase-apply",
      "sequencer",
      "info/sparse-checkout",
    ]) {
      try {
        await lstat(join(root, ".git", name));
        throw new Error("In-progress or sparse repository unsupported");
      } catch (error) {
        if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT"))
          throw error;
      }
    }
  }
  private async remoteList(
    root: string,
    workspaceId: string,
    branch: string | null,
  ): Promise<GitRemote[]> {
    const names = (await this.text(root, ["remote"])).trim().split("\n").filter(Boolean);
    if (names.length > 8) throw new Error("Remote catalog limit");
    const remotes: GitRemote[] = [];
    for (const name of names) {
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(name)) {
        remotes.push({
          name: "[unsupported]",
          fetch: "[hidden]",
          push: "[hidden]",
          permitted: false,
        });
        continue;
      }
      const fetchValues = (await this.text(root, ["remote", "get-url", "--all", name]))
        .trim()
        .split("\n");
      const pushValues = (await this.text(root, ["remote", "get-url", "--push", "--all", name]))
        .trim()
        .split("\n");
      const fetch = fetchValues.length === 1 ? githubUrl(fetchValues[0]!) : null,
        push = pushValues.length === 1 ? githubUrl(pushValues[0]!) : null;
      const fixture = this.fixtures.find(
        (item) =>
          item.workspaceId === workspaceId &&
          item.remote === name &&
          item.branch === branch &&
          fetchValues[0] === item.path &&
          pushValues[0] === item.path &&
          fetchValues.length === 1 &&
          pushValues.length === 1,
      );
      const permitted =
        !!fixture ||
        !!(
          fetch &&
          push &&
          fetch === push &&
          this.policy.credentialHelper &&
          this.policy.destinations.some(
            (item) =>
              item.workspaceId === workspaceId &&
              item.remote === name &&
              item.branch === branch &&
              githubUrl(`https://github.com/${item.repository}.git`) === push,
          )
        );
      remotes.push({
        name,
        fetch: fixture ? fixture.path : (fetch ?? "[unsupported or sensitive URL hidden]"),
        push: fixture ? fixture.path : (push ?? "[unsupported or sensitive URL hidden]"),
        permitted,
      });
    }
    return remotes;
  }
  private async capture(): Promise<Context> {
    const local = await this.access.status();
    if (local.workspace.status !== "connected" || !local.workspace.id)
      throw new Error("Connect an approved workspace");
    const root = await this.access.gitRoot();
    await this.guard(root);
    const rootIdentity = await this.access.repositoryIdentity();
    const config = await this.boundedFile(join(root, ".git", "config"), 131072);
    const index = await this.boundedFile(join(root, ".git", "index"));
    const symbolic = await this.run(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
    const branch = symbolic.status === "succeeded" ? symbolic.stdout.trim() : null;
    if (branch !== null && !branchAllowed(branch)) throw new Error("Unsupported branch");
    const headResult = await this.run(root, ["rev-parse", "--verify", "HEAD"]);
    const head = headResult.status === "succeeded" ? headResult.stdout.trim() : null;
    if (head !== null && !objectId(head)) throw new Error("Invalid HEAD");
    const raw = await this.text(root, [
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
      "--ignore-submodules=all",
    ]);
    const rows = raw.split("\0").filter(Boolean);
    if (rows.length > 256) throw new Error("Status limit exceeded");
    const rawEntries = await this.text(root, ["ls-files", "--stage", "-z"]);
    const indexed = new Map<string, string>();
    for (const entry of rawEntries.split("\0").filter(Boolean)) {
      const separator = entry.indexOf("\t");
      if (separator < 0) throw new Error("Malformed Git index entry");
      const path = entry.slice(separator + 1);
      indexed.set(path, (indexed.get(path) ?? "") + entry + "\0");
    }
    const files: GitFile[] = [];
    const omittedVersions: { path: string; version: string; identity: string | null }[] = [];
    let blockedStaged = 0,
      omitted = 0,
      reviewBytes = 0,
      stagedBytes = 0;
    for (let cursor = 0; cursor < rows.length; cursor++) {
      this.scope.getStore()?.throwIfAborted();
      const row = rows[cursor]!;
      const staged = row[0] !== " " && row[0] !== "?";
      const path = row.slice(3);
      if (!/^[ MADRCU?!]{2} /.test(row) || /[RC]/.test(row.slice(0, 2))) {
        if (/[RC]/.test(row.slice(0, 2))) cursor++;
        omitted++;
        if (staged) blockedStaged++;
        continue;
      }
      try {
        const source = await this.access.changeSnapshot(path);
        if (source.text === null || source.version === null || /[DU]/.test(row.slice(0, 2)))
          throw new Error();
        const entries = indexed.get(path) ?? "";
        const entry = /^(100644|100755) ([a-f0-9]{40,64}) 0\t/.exec(entries);
        if (entries && (!entry || entries.split("\0").filter(Boolean).length !== 1))
          throw new Error();
        const stagedObject = entry?.[2] ?? null;
        if (staged && stagedObject) {
          const blob = await this.text(root, ["cat-file", "blob", stagedObject]);
          if (
            blob.includes("\0") ||
            Buffer.byteLength(blob) > 65536 ||
            this.history.sanitize(blob).redacted
          )
            throw new Error();
        }
        const flags = [
          "--text",
          "--no-ext-diff",
          "--no-textconv",
          "--no-renames",
          "--ignore-submodules=all",
          "--no-color",
        ];
        const stagedDiff = staged
          ? await this.text(root, ["diff", "--cached", ...flags, "--", path])
          : "";
        const unstagedDiff =
          row[0] === "?"
            ? `+++ new file ${path}\n${source.text}`
            : row[1] === " "
              ? ""
              : await this.text(root, ["diff", ...flags, "--", path]);
        if (
          stagedDiff.includes("\0") ||
          unstagedDiff.includes("\0") ||
          this.history.sanitize({ stagedDiff, unstagedDiff }).redacted
        )
          throw new Error();
        const file = {
          path,
          index: row[0]!,
          worktree: row[1]!,
          canStage: row[1] !== " " && row[1] !== "D",
          staged,
          content: source.text,
          version: source.version,
          identity: source.identity,
          mode: entry?.[1] ?? (source.mode & 0o111 ? "100755" : "100644"),
          stagedObject,
          stagedDiff,
          unstagedDiff,
        };
        const bytes = Buffer.byteLength(JSON.stringify(file));
        const stagedSize = Buffer.byteLength(stagedDiff);
        if (reviewBytes + bytes > 196608 || stagedBytes + stagedSize > 65536) {
          omittedVersions.push({ path, version: source.version, identity: source.identity });
          omitted++;
          if (staged) blockedStaged++;
          continue;
        }
        reviewBytes += bytes;
        stagedBytes += stagedSize;
        files.push(file);
      } catch {
        omitted++;
        if (staged) blockedStaged++;
      }
    }
    // Porcelain may hide staged gitlinks when submodule traversal is disabled. Inspect the index
    // independently without entering submodule worktrees; every actual staged path needs a review.
    const stagedPaths = (
      await this.text(root, [
        "diff",
        "--cached",
        "--name-only",
        "-z",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--ignore-submodules=none",
        "--",
      ])
    )
      .split("\0")
      .filter(Boolean);
    blockedStaged = Math.max(
      blockedStaged,
      stagedPaths.filter((path) => !files.some((file) => file.path === path && file.staged)).length,
    );
    const remotes = await this.remoteList(root, local.workspace.id, branch);
    const stagedDiff = files
      .filter((item) => item.staged)
      .map((item) => item.stagedDiff)
      .join("");
    if (Buffer.byteLength(stagedDiff) > 65536) throw new Error("Staged diff limit");
    const state: GitState = {
      available: true,
      reason: omitted
        ? "Bounded review: some excluded, unsupported or oversized entries are omitted. Only displayed files can be staged; every staged file must be fully reviewed before committing."
        : "",
      workspaceId: local.workspace.id,
      fingerprint: "",
      branch,
      head,
      files,
      remotes,
      stagedDiff,
      blockedStaged,
      omitted,
      localActions: this.policy.localWorkspaces.includes(local.workspace.id),
      author: this.policy.author,
      reconciliationRequired: false,
    };
    if (Buffer.byteLength(JSON.stringify(state)) > 524288)
      throw new Error("Repository review size limit");
    state.fingerprint = digest({
      state,
      rootIdentity,
      config: config ? hash(config) : null,
      index: index ? hash(index) : null,
      rawStatus: raw,
      entries: rawEntries,
      omittedVersions,
    });
    if (this.history.sanitize(state).redacted) throw new Error("Sensitive repository state");
    state.reconciliationRequired = (await this.actions(local.workspace.id)).some(
      (item) => item.status === "reconciliation_required",
    );
    return { root, index, state };
  }
  async inspect(): Promise<GitState> {
    try {
      return await this.budget(15000, async () => (await this.capture()).state);
    } catch (error) {
      const diagnostic =
        error instanceof Error &&
        ["Git inspection deadline", "Git action deadline"].includes(error.message)
          ? "inspection_deadline"
          : error instanceof Error &&
              error.message === "Git operation failed, exceeded bounds, or needs reconciliation"
            ? "command_failed"
            : error instanceof Error &&
                [
                  "Repository review size limit",
                  "Status limit exceeded",
                  "Staged diff limit",
                ].includes(error.message)
              ? "review_limit"
              : "review_required";
      return {
        ...empty(
          "No supported Git repository, host Git unavailable, or repository requires local review. Workspace browsing and proposals remain usable.",
          (await this.access.status()).workspace.id,
        ),
        diagnostic,
      };
    }
  }
  private audit(kind: string, id: string, payload: unknown): void {
    if (this.history.sanitize(payload).redacted) throw new Error("Sensitive audit rejected");
    const stored: unknown = this.history.record(kind, { runId: id }, payload);
    if (stored !== undefined) {
      if (stored instanceof Promise) void stored.catch(() => {});
      throw new Error("Synchronous storage required");
    }
  }
  async actions(workspaceId?: string): Promise<GitActionView[]> {
    const selected = workspaceId ?? (await this.access.status()).workspace.id;
    const records = this.history.readRecords();
    const views: GitActionView[] = [];
    for (const record of records.filter((item) => item.kind === "git.prepared")) {
      const action = record.payload as GitAction;
      const { digest: expected, ...body } = action;
      if (
        record.redacted ||
        digest(body) !== expected ||
        action.id !== record.identity.runId ||
        this.history.sanitize(action).redacted
      )
        throw new Error("Corrupt Git action requires reconciliation");
      if (action.workspaceId !== selected) continue;
      const events = records.filter((item) => item.identity.runId === action.id);
      let reserved = false;
      try {
        this.history.inspectOperation(`git/action/${action.id}`);
        reserved = true;
      } catch (error) {
        if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT"))
          throw error;
      }
      const completed = events.filter((item) => item.kind === "git.completed");
      const outcome = completed[0]?.payload as { digest: string; evidence: string } | undefined;
      const approved = events.filter((item) => item.kind === "git.approved");
      const success =
        reserved &&
        completed.length === 1 &&
        outcome?.digest === expected &&
        typeof outcome.evidence === "string" &&
        !!outcome.evidence &&
        approved.length === 1 &&
        (approved[0]!.payload as { digest: string }).digest === expected &&
        !events.some((item) => item.redacted || item.kind === "git.failed");
      views.push({
        action,
        status: success
          ? "completed"
          : reserved || events.some((item) => ["git.started", "git.failed"].includes(item.kind))
            ? "reconciliation_required"
            : events.some((item) => item.kind === "git.rejected")
              ? "rejected"
              : "prepared",
        evidence: success ? outcome!.evidence : "",
      });
    }
    return views.sort((a, b) => b.action.createdAt.localeCompare(a.action.createdAt));
  }
  async prepare(
    kind: GitAction["kind"],
    data: { fingerprint: string; paths?: string[]; message?: string; remote?: string },
  ): Promise<GitActionView> {
    if (!data || typeof data.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(data.fingerprint))
      throw new Error("Repository inspection unavailable or invalid; refresh before preparation");
    return this.budget(15000, () => this.prepareInternal(kind, data));
  }
  private async prepareInternal(
    kind: GitAction["kind"],
    data: Parameters<GitService["prepare"]>[1],
  ): Promise<GitActionView> {
    const { state } = await this.capture();
    if (
      !state.localActions ||
      state.reconciliationRequired ||
      !state.branch ||
      state.fingerprint !== data.fingerprint
    )
      throw new Error("Stale, disabled, detached, or unresolved repository");
    const paths = data.paths ?? [];
    if (new Set(paths).size !== paths.length || paths.length > 16)
      throw new Error("Select at most sixteen distinct files");
    if (
      kind === "stage" &&
      (!paths.length ||
        paths.some((path) => !state.files.some((file) => file.path === path && file.canStage)))
    )
      throw new Error("Unsupported staging selection");
    const message = data.message ?? "";
    if (
      kind === "commit" &&
      (!message.trim() ||
        message.length > 2000 ||
        /[\x00-\x08\x0b-\x1f\x7f]/.test(message) ||
        !state.author ||
        !state.stagedDiff ||
        state.blockedStaged)
    )
      throw new Error("Commit requires exact supported staged diff, identity and message");
    const destination =
      kind === "push"
        ? (state.remotes.find((remote) => remote.name === data.remote && remote.permitted) ?? null)
        : null;
    if (kind === "push" && (!destination || !state.head))
      throw new Error("Push destination is not host approved");
    if (!["stage", "commit", "push"].includes(kind)) throw new Error("Unsupported action");
    const createdAt = new Date().toISOString();
    const body = {
      id: randomUUID(),
      kind,
      workspaceId: state.workspaceId!,
      fingerprint: state.fingerprint,
      createdAt,
      expiresAt: new Date(Date.now() + 300000).toISOString(),
      paths: kind === "stage" ? paths : [],
      message: kind === "commit" ? message : "",
      stagedDiff:
        kind === "stage"
          ? state.files
              .filter((file) => paths.includes(file.path))
              .map(
                (file) =>
                  `Exact proposed content: ${file.path} (${Buffer.byteLength(file.content)} UTF-8 bytes, mode ${file.mode})\n${file.content}`,
              )
              .join("\n")
          : state.stagedDiff,
      branch: state.branch,
      commit: state.head,
      destination,
      author: state.author,
    };
    if (Buffer.byteLength(JSON.stringify(body)) > 262144)
      throw new Error("Approval review size limit");
    const action = { ...body, digest: digest(body) };
    this.audit("git.prepared", action.id, action);
    return { action, status: "prepared", evidence: "" };
  }
  async approve(id: string, approvedDigest: string): Promise<GitActionView> {
    return this.budget(60000, () => this.approveInternal(id, approvedDigest));
  }
  private async approveInternal(id: string, approvedDigest: string): Promise<GitActionView> {
    if (this.busy) throw new Error("Another Git action is active");
    this.busy = true;
    let reserved = false,
      known = false,
      lock: Awaited<ReturnType<typeof open>> | undefined;
    let lockPath = "",
      alternate = "";
    try {
      const view = (await this.actions()).find((item) => item.action.id === id);
      known = !!view;
      if (
        !view ||
        view.status !== "prepared" ||
        view.action.digest !== approvedDigest ||
        Date.parse(view.action.expiresAt) < Date.now()
      )
        throw new Error("Approval unavailable or expired");
      const action = view.action;
      const context = await this.capture();
      const { root, state } = context;
      if (
        !state.localActions ||
        state.reconciliationRequired ||
        state.fingerprint !== action.fingerprint
      )
        throw new Error("Stale repository or changed remote");
      const operation = `git/action/${id}`;
      const result: unknown = this.history.reserve(
        {
          runId: id,
          taskExecutionId: randomUUID(),
          attemptId: randomUUID(),
          logicalOperationId: operation,
        },
        { logicalOperationId: operation, repeatability: "non-repeatable" },
        approvedDigest,
      );
      if (result !== undefined) {
        if (result instanceof Promise) void result.catch(() => {});
        throw new Error("Synchronous reservation required");
      }
      reserved = true;
      this.audit("git.approved", id, {
        digest: approvedDigest,
        actor: "human",
        kind: action.kind,
        destination: action.destination,
        branch: action.branch,
        commit: action.commit,
      });
      lockPath = join(root, ".git", "index.lock");
      lock = await open(lockPath, "wx", 0o600);
      this.audit("git.started", id, { digest: approvedDigest, kind: action.kind });
      let evidence = "";
      if (action.kind === "stage") {
        alternate = join(root, ".git", `thala-index-${id}`);
        if (context.index) {
          const file = await open(alternate, "wx", 0o600);
          try {
            await file.writeFile(context.index);
            await file.sync();
          } finally {
            await file.close();
          }
        } else await this.text(root, ["read-tree", "--empty"], { index: alternate });
        const expected: string[] = [];
        for (const path of action.paths) {
          const file = state.files.find((item) => item.path === path)!;
          const blob = (
            await this.text(root, ["hash-object", "-w", "--stdin", "--no-filters"], {
              stdin: file.content,
            })
          ).trim();
          if (!objectId(blob)) throw new Error("Invalid blob");
          expected.push(`${path}: ${blob}`);
          await this.text(
            root,
            ["update-index", "--add", "--cacheinfo", `${file.mode},${blob},${path}`],
            { index: alternate },
          );
        }
        if ((await this.capture()).state.fingerprint !== action.fingerprint)
          throw new Error("Repository changed during staging");
        const bytes = await this.boundedFile(alternate);
        if (!bytes) throw new Error("Staging index unavailable");
        await lock.writeFile(bytes);
        await lock.sync();
        await lock.close();
        lock = undefined;
        this.scope.getStore()?.throwIfAborted();
        await rename(lockPath, join(root, ".git", "index"));
        lockPath = "";
        for (let index = 0; index < action.paths.length; index++) {
          const path = action.paths[index]!;
          const staged = await this.text(root, ["ls-files", "--stage", "--", path]);
          if (!staged.includes(expected[index]!.split(": ")[1]!))
            throw new Error("Staging verification failed");
        }
        evidence = `Exact approved UTF-8 bytes staged without filters.\n${expected.join("\n")}`;
      } else if (action.kind === "commit") {
        if (!action.author || state.blockedStaged || state.stagedDiff !== action.stagedDiff)
          throw new Error("Staged diff changed");
        if (!context.index) throw new Error("Index missing");
        alternate = join(root, ".git", `thala-index-${id}`);
        const copy = await open(alternate, "wx", 0o600);
        try {
          await copy.writeFile(context.index);
          await copy.sync();
        } finally {
          await copy.close();
        }
        const tree = (await this.text(root, ["write-tree"], { index: alternate })).trim();
        if (!objectId(tree)) throw new Error("Invalid tree");
        const commit = (
          await this.text(
            root,
            ["commit-tree", tree, ...(action.commit ? ["-p", action.commit] : [])],
            { stdin: action.message + "\n", identity: action.author },
          )
        ).trim();
        if (!objectId(commit)) throw new Error("Invalid commit");
        const metadata = await this.text(root, ["cat-file", "commit", commit]);
        const boundary = metadata.indexOf("\n\n");
        const parents = metadata
          .slice(0, boundary)
          .split("\n")
          .filter((line) => line.startsWith("parent "));
        if (
          !metadata.startsWith(`tree ${tree}\n`) ||
          JSON.stringify(parents) !==
            JSON.stringify(action.commit ? [`parent ${action.commit}`] : []) ||
          boundary < 0 ||
          metadata.slice(boundary + 2) !== action.message + "\n"
        )
          throw new Error("Commit content verification failed");
        if ((await this.capture()).state.fingerprint !== action.fingerprint)
          throw new Error("Repository changed during commit");
        await this.text(root, [
          "update-ref",
          `refs/heads/${action.branch}`,
          commit,
          action.commit ?? "0".repeat(commit.length),
        ]);
        const observed = (
          await this.text(root, ["rev-parse", "--verify", `refs/heads/${action.branch}`])
        ).trim();
        if (observed !== commit) throw new Error("Commit reference verification failed");
        evidence = `Local commit ${commit}\nBranch ${action.branch}\nTree ${tree}\nParent ${action.commit ?? "(initial commit)"}\nNo hooks or signing programs executed.`;
      } else {
        const destination = state.remotes.find(
          (item) =>
            item.name === action.destination?.name &&
            item.push === action.destination.push &&
            item.permitted,
        );
        if (!destination || !action.commit) throw new Error("Destination changed");
        const fixture = this.fixtures.some(
          (item) =>
            item.workspaceId === action.workspaceId &&
            item.remote === destination.name &&
            item.path === destination.push &&
            item.branch === action.branch,
        );
        const options = { push: true, fixture };
        if ((await this.capture()).state.fingerprint !== action.fingerprint)
          throw new Error("Repository changed before push");
        await this.text(
          root,
          [
            "push",
            "--porcelain",
            "--no-follow-tags",
            "--recurse-submodules=no",
            "--",
            destination.push,
            `${action.commit}:refs/heads/${action.branch}`,
          ],
          options,
        );
        const observed = await this.text(
          root,
          ["ls-remote", "--heads", "--", destination.push, `refs/heads/${action.branch}`],
          options,
        );
        if (observed.trim() !== `${action.commit}\trefs/heads/${action.branch}`)
          throw new Error("Remote verification unavailable or mismatched");
        evidence = `Destination ${destination.push}\nBranch ${action.branch}\nCommit ${action.commit}\nRemote ref independently observed at the approved commit; no force option used.`;
      }
      this.audit("git.completed", id, { digest: approvedDigest, evidence });
      return { action, status: "completed", evidence };
    } catch {
      if (reserved)
        this.audit("git.failed", id, {
          reason:
            "Git action may be partial or ambiguous; host reconciliation required. No retry or rollback was attempted.",
        });
      else if (known)
        this.audit("git.rejected", id, {
          reason:
            "Approval mismatched, expired, duplicate, stale or disabled; no Git mutation dispatched.",
        });
      throw new Error(
        reserved
          ? "Git reconciliation required; inspect repository and durable records"
          : "Git approval rejected; reload state and prepare a new review",
      );
    } finally {
      if (lock) await lock.close().catch(() => {});
      if (lockPath && lock) await unlink(lockPath).catch(() => {});
      if (alternate) await unlink(alternate).catch(() => {});
      this.busy = false;
    }
  }
}

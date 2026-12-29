import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { LocalExecutionHistory } from "../../dist/src/history.js";
import { SubprocessExecutor } from "../../dist/src/subprocess.js";
import { strictJson } from "../../dist/src/deterministic.js";
import {
  AgentRegistry,
  SequentialOrchestrator,
  VerificationEngine,
  textEqualsVerifier,
  MemoryLogger,
} from "../../dist/src/index.js";
import { LocalAccess } from "./local-access.js";
import type {
  ChangeEvidence,
  ChangeProposal,
  ChangeView,
  ProposedFile,
  GitInspection,
} from "./change-contracts.js";
export const contentHash = (text: string) =>
  createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
function proposalDigest(proposal: Omit<ChangeProposal, "digest">): string {
  return contentHash(JSON.stringify(proposal));
}
const uuid = /^[0-9a-f-]{36}$/;
/** Proposals are data. This service executes no agent instructions, scripts or patch commands. */
export class ChangeService {
  private busy = false;
  private gitBusy = false;
  constructor(
    private readonly access: LocalAccess,
    private readonly history: LocalExecutionHistory,
    private readonly gitExecutable?: string,
  ) {}
  private audit(kind: string, id: string, payload: unknown): void {
    if (this.history.sanitize(payload).redacted)
      throw new Error("Sensitive change record rejected");
    const stored: unknown = this.history.record(kind, { runId: id }, payload);
    if (stored !== undefined) {
      if (stored instanceof Promise) void stored.catch(() => {});
      throw new Error("Synchronous durable recording required");
    }
  }
  async propose(author: { kind: "agent"; id: string }, input: unknown): Promise<ChangeView> {
    if (!author || author.kind !== "agent" || !/^[a-z][a-z0-9-]{0,47}$/.test(author.id))
      throw new Error("Invalid agent identity");
    // Canonical strict JSON detaches untrusted plain data and rejects prototype/accessor input.
    const clean = this.history.sanitize(input);
    if (clean.redacted) throw new Error("Sensitive proposal rejected");
    const data = strictJson(JSON.stringify(clean.value)) as { files?: unknown };
    if (
      !data ||
      typeof data !== "object" ||
      Object.keys(data).join(",") !== "files" ||
      !Array.isArray(data.files) ||
      !data.files.length ||
      data.files.length > 4 ||
      Buffer.byteLength(JSON.stringify(data)) > 65536
    )
      throw new Error("Expected one to four bounded files");
    const blocked = (await this.list(true))
      .filter((item) => item.status === "reconciliation_required")
      .flatMap((item) =>
        item.proposal.files.map((file) =>
          process.platform === "win32" ? file.path.toLowerCase() : file.path,
        ),
      );
    const files: ProposedFile[] = [];
    let workspaceId = "",
      workspaceFingerprint = "";
    const seen = new Set<string>();
    for (const item of data.files) {
      if (
        !item ||
        typeof item !== "object" ||
        Object.keys(item).sort().join(",") !== "content,path" ||
        typeof item.path !== "string" ||
        typeof item.content !== "string" ||
        item.content.includes("\0") ||
        Buffer.byteLength(item.content) > 32768 ||
        Buffer.from(item.content).toString("utf8") !== item.content
      )
        throw new Error("Malformed file change; deletion unsupported");
      const pathKey = process.platform === "win32" ? item.path.toLowerCase() : item.path;
      if (blocked.includes(pathKey))
        throw new Error(
          "Target has an unresolved interrupted proposal; host reconciliation required",
        );
      if (seen.has(pathKey)) throw new Error("Duplicate proposal path");
      seen.add(pathKey);
      const snapshot = await this.access.changeSnapshot(item.path);
      if (
        files.length &&
        (workspaceId !== snapshot.workspaceId || workspaceFingerprint !== snapshot.fingerprint)
      )
        throw new Error("Workspace changed during proposal");
      if (snapshot.text === item.content) throw new Error("No change proposed");
      workspaceId = snapshot.workspaceId;
      workspaceFingerprint = snapshot.fingerprint;
      files.push({
        path: item.path,
        content: item.content,
        before: snapshot.text,
        baseVersion: snapshot.version,
        baseIdentity: snapshot.identity,
        contentHash: contentHash(item.content),
      });
    }
    const body = {
      id: randomUUID(),
      workspaceId,
      workspaceFingerprint,
      author: { kind: "agent" as const, id: author.id },
      createdAt: new Date().toISOString(),
      files,
    };
    const proposal = { ...body, digest: proposalDigest(body) };
    this.audit("change.proposed", proposal.id, proposal);
    return { proposal, status: "proposed", evidence: [] };
  }
  async list(all = false): Promise<ChangeView[]> {
    const current = await this.access.status();
    const records = this.history.readRecords();
    const views: ChangeView[] = [];
    for (const record of records.filter((item) => item.kind === "change.proposed")) {
      const proposal = record.payload as ChangeProposal;
      if (
        record.redacted ||
        !proposal ||
        !uuid.test(proposal.id) ||
        record.identity.runId !== proposal.id ||
        this.history.sanitize(proposal).redacted
      )
        throw new Error("Corrupt or sensitive proposal requires reconciliation");
      const { digest, ...body } = proposal;
      if (
        proposalDigest(body) !== digest ||
        proposal.files.some(
          (file) =>
            contentHash(file.content) !== file.contentHash ||
            (file.before === null ? null : contentHash(file.before)) !== file.baseVersion,
        )
      )
        throw new Error("Proposal integrity failed");
      if (proposal.workspaceId !== current.workspace.id) continue;
      const events = records.filter(
        (item) => item.identity.runId === proposal.id && item.kind !== "change.proposed",
      );
      const complete = events.filter((item) => item.kind === "change.applied");
      let reserved = false;
      try {
        this.history.inspectOperation(`change/proposal/${proposal.id}`);
        reserved = true;
      } catch (error) {
        if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT"))
          throw error;
      }
      const outcome = complete[0]?.payload as
        | { digest?: string; evidence?: ChangeEvidence[] }
        | undefined;
      const approved = events.filter((item) => item.kind === "change.approved");
      const approval = approved[0]?.payload as
        | { digest?: string; paths?: string[]; actor?: string }
        | undefined;
      const evidenceValid =
        Array.isArray(outcome?.evidence) &&
        outcome.evidence.length === proposal.files.length &&
        proposal.files.every((file, index) => {
          const item = outcome.evidence![index];
          return (
            item &&
            item.path === file.path &&
            item.passed === true &&
            item.expectedHash === file.contentHash &&
            item.observedHash === file.contentHash &&
            events.some(
              (event) =>
                event.kind === "change.verified" &&
                JSON.stringify(event.payload) === JSON.stringify(item),
            )
          );
        });
      const success =
        complete.length === 1 &&
        !events.some((item) => item.redacted || item.kind === "change.failed") &&
        outcome?.digest === digest &&
        evidenceValid &&
        approved.length === 1 &&
        approval?.digest === digest &&
        approval.actor === "human" &&
        JSON.stringify(approval.paths) ===
          JSON.stringify(proposal.files.map((file) => file.path)) &&
        events.filter((item) => item.kind === "change.started").length === 1 &&
        reserved;
      const status = success
        ? "applied"
        : events.some((item) => item.kind !== "change.rejected") || reserved
          ? "reconciliation_required"
          : "proposed";
      views.push({ proposal, status, evidence: success ? outcome!.evidence! : [] });
    }
    const sorted = views.sort((a, b) => b.proposal.createdAt.localeCompare(a.proposal.createdAt));
    return all ? sorted : sorted.slice(0, 20);
  }
  /** Called only by the explicit human approval route. Never available as an agent capability. */
  async approveAndApply(id: string, digest: string, paths: readonly string[]): Promise<ChangeView> {
    if (this.busy) throw new Error("Application already in progress");
    this.busy = true;
    let started = false;
    let candidateId: string | undefined;
    try {
      const view = (await this.list()).find((item) => item.proposal.id === id);
      candidateId = view?.proposal.id;
      if (
        !view ||
        view.status !== "proposed" ||
        view.proposal.digest !== digest ||
        JSON.stringify(paths) !== JSON.stringify(view.proposal.files.map((item) => item.path))
      )
        throw new Error("Approval does not match an available proposal");
      const proposal = view.proposal;
      const snapshots = [];
      for (const file of proposal.files) {
        const snapshot = await this.access.changeSnapshot(file.path);
        if (
          snapshot.workspaceId !== proposal.workspaceId ||
          snapshot.fingerprint !== proposal.workspaceFingerprint ||
          snapshot.version !== file.baseVersion ||
          snapshot.identity !== file.baseIdentity
        )
          throw new Error("Stale proposal; request a new review");
        snapshots.push(snapshot);
      }
      const identity = { runId: id, taskExecutionId: randomUUID(), attemptId: randomUUID() };
      const reserve = (logicalOperationId: string, fingerprint: string) => {
        const result: unknown = this.history.reserve(
          { ...identity, logicalOperationId },
          { logicalOperationId, repeatability: "non-repeatable" },
          fingerprint,
        );
        if (result !== undefined) {
          if (result instanceof Promise) void result.catch(() => {});
          throw new Error("Synchronous reservation required");
        }
      };
      reserve(`change/proposal/${id}`, digest);
      started = true;
      this.audit("change.approved", id, {
        digest,
        paths,
        actor: "human",
        criterion: "Exact UTF-8 bytes at each approved path; no semantic correctness claim",
      });
      // Permanent version reservations stop competing/restarted writers using the same original file.
      for (const file of proposal.files)
        reserve(
          `change/target/${contentHash(
            `${proposal.workspaceFingerprint}/${
              process.platform === "win32" ? file.path.toLowerCase() : file.path
            }/${file.baseVersion ?? "absent"}`,
          )}`,
          digest,
        );
      this.audit("change.started", id, { digest });
      const evidence: ChangeEvidence[] = [];
      for (let index = 0; index < proposal.files.length; index++) {
        const file = proposal.files[index]!;
        await this.access.writeChange(snapshots[index]!, file.content);
        const observed = await this.access.changeSnapshot(file.path);
        const item = {
          path: file.path,
          expectedHash: file.contentHash,
          observedHash: observed.version,
          passed: observed.version === file.contentHash,
        };
        this.audit("change.verified", id, item);
        evidence.push(item);
        if (!item.passed) throw new Error("Post-write verification failed");
      }
      for (const file of proposal.files) {
        const final = await this.access.changeSnapshot(file.path);
        if (
          final.workspaceId !== proposal.workspaceId ||
          final.fingerprint !== proposal.workspaceFingerprint ||
          final.version !== file.contentHash
        )
          throw new Error("Final application verification failed");
      }
      this.audit("change.applied", id, { digest, evidence });
      return { proposal, status: "applied", evidence };
    } catch {
      if (started)
        this.audit("change.failed", id, {
          status: "reconciliation_required",
          reason:
            "Application interrupted, conflicted, or storage/verification failed; inspect files and history before any new proposal",
        });
      else if (candidateId)
        this.audit("change.rejected", candidateId, {
          reason:
            "Approval mismatch, stale target, duplicate, boundary, or required storage rejected; application was not started",
        });
      throw new Error(
        started
          ? "Reconciliation required; no automatic replay or rollback"
          : "Approval rejected: mismatch, stale files, boundary, duplicate, or storage failure",
      );
    } finally {
      this.busy = false;
    }
  }
  async offlineExample(): Promise<ChangeView> {
    const prior = await this.access.changeSnapshot("thala-proposal-demo.txt");
    const content =
      prior.text === null
        ? "THALA offline proposal\nHuman approval is required before application.\n"
        : `${prior.text}Additional explicitly reviewed offline change.\n`;
    const data = { files: [{ path: "thala-proposal-demo.txt", content }] };
    const reference = JSON.stringify(data);
    const registry = new AgentRegistry();
    registry.register({
      config: {
        id: "offline-change-fixture",
        description: "Deterministic offline change proposer",
        model: "offline",
      },
      execute: async () => reference,
    });
    const engine = new SequentialOrchestrator(
      registry,
      new MemoryLogger(),
      new VerificationEngine([textEqualsVerifier]),
      undefined,
      {
        history: this.history,
        operations: {
          propose: {
            logicalOperationId: `change-fixture/${randomUUID()}`,
            repeatability: "repeatable",
          },
        },
      },
    );
    const result = await engine.run(
      [
        {
          id: "propose",
          agentId: "offline-change-fixture",
          instruction: "Return the fixed offline proposal as JSON; no tools",
          input: "",
          acceptanceCriteria: [
            {
              id: "fixture-contract",
              description: "Exact independently specified fixture output",
              verifierId: "text.equals",
              expected: reference,
            },
          ],
        },
      ],
      { timeoutMs: 2000 },
    );
    const task = result.results[0];
    if (result.status !== "succeeded" || task?.status !== "succeeded")
      throw new Error("Offline proposal verification failed");
    return this.propose({ kind: "agent", id: "offline-change-fixture" }, strictJson(task.output));
  }
  async inspectGit(kind: "status" | "diff", path?: string): Promise<GitInspection> {
    if (this.gitBusy) throw new Error("Git inspection already in progress");
    this.gitBusy = true;
    try {
      return await this.inspectGitInternal(kind, path);
    } finally {
      this.gitBusy = false;
    }
  }
  private async inspectGitInternal(kind: "status" | "diff", path?: string): Promise<GitInspection> {
    if (!this.gitExecutable)
      return {
        status: "unavailable",
        text: "Host Git executable is not configured.",
        truncated: false,
      };
    const root = await this.access.gitRoot();
    let args: string[];
    if (kind === "diff") {
      if (!path) throw new Error("Choose one approved text file");
      await this.access.changeSnapshot(path);
      args = [
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--ignore-submodules=all",
        "--no-color",
        "--",
        path,
      ];
    } else
      args = [
        "status",
        "--porcelain=v1",
        "-z",
        "--untracked-files=normal",
        "--ignore-submodules=all",
      ];
    const executor = new SubprocessExecutor({
      executable: this.gitExecutable,
      workingDirectory: root,
      approvedWorkingDirectories: [root],
      inheritEnvironment: ["SYSTEMROOT", "WINDIR", "TEMP", "TMP"],
      environment: {
        GIT_OPTIONAL_LOCKS: "0",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
        GIT_TERMINAL_PROMPT: "0",
        GIT_PAGER: "",
        GIT_LITERAL_PATHSPECS: "1",
      },
      timeoutMs: 5000,
      maxStdoutBytes: 65536,
      maxStderrBytes: 4096,
    });
    const prefix = [
      "--no-pager",
      "--no-lazy-fetch",
      "--no-replace-objects",
      `--git-dir=${join(root, ".git")}`,
      `--work-tree=${root}`,
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=",
      "-c",
      "diff.external=",
      "-c",
      "diff.autoRefreshIndex=false",
    ];
    const includes = await executor.execute({
      args: [
        ...prefix,
        "config",
        "--no-includes",
        "--get-regexp",
        "^(include|includeif\\..*)\\.path$",
      ],
    });
    if (includes.status !== "nonzero_exit" || includes.exitCode !== 1)
      return {
        status: "unavailable",
        text: "Git configuration includes are unsupported; inspect them locally.",
        truncated: includes.stdoutTruncated,
      };
    // status/diff may invoke repository-configured clean/process filters. Never run them.
    // config inspection itself only reads data; any filter setting blocks inspection.
    const filters = await executor.execute({
      args: [...prefix, "config", "--no-includes", "--get-regexp", "^filter\\."],
    });
    if (filters.status !== "nonzero_exit" || filters.exitCode !== 1)
      return {
        status: "unavailable",
        text: "Git inspection requires a repository without configured content filters; no filters were executed.",
        truncated: filters.stdoutTruncated,
      };
    const result = await executor.execute({ args: [...prefix, ...args] });
    if (result.status !== "succeeded" || result.exitCode !== 0)
      return {
        status: "unavailable",
        text: "Git unavailable, not a repository, or inspection exceeded its bounds.",
        truncated: result.stdoutTruncated,
      };
    let text = result.stdout,
      truncated = false;
    if (kind === "status") {
      const visible: string[] = [];
      const rows = text.split("\0").filter(Boolean);
      for (let index = 0; index < rows.length; index++) {
        if (index >= 256 || visible.length >= 200) {
          truncated = true;
          break;
        }
        const row = rows[index]!;
        if (!/^[ MADRCU?!]{2} /.test(row)) continue;
        if (/^[RC]|^.[RC]/.test(row)) {
          index++;
          continue;
        }
        try {
          await this.access.changeSnapshot(row.slice(3));
          visible.push(row);
        } catch {
          /* Excluded and unsupported names do not enter the UI. */
        }
      }
      text = visible.join("\n") || "No supported visible changes (excluded paths are omitted).";
    }
    return { status: "available", text: this.history.sanitize(text).value, truncated };
  }
}

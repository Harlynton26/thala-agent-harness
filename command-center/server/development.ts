import { createHash, randomUUID } from "node:crypto";
import { connectionCapabilities } from "../../dist/src/index.js";
import type {
  HostConnection,
  ModelRequest,
  ModelResponse,
  AgentDefinition,
  HarnessConfiguration,
} from "../../dist/src/index.js";
import { strictJson } from "../../dist/src/deterministic.js";
import { LocalExecutionHistory } from "../../dist/src/history.js";
import { CommandController, defaultConfiguration } from "./controller.js";
import { ChangeService } from "./changes.js";
import { LocalAccess } from "./local-access.js";
import { executeFunctionalCheck } from "./functional-check.js";
import { fields, integer, validateDevelopmentHost } from "./development-host.js";
import type {
  DevelopmentHost,
  DevelopmentRun,
  DevelopmentRequest,
  DevelopmentStatus,
  SourceVersion,
  FunctionalReview,
  DevelopmentConnection,
} from "./development-contracts.js";
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const terminal = [
  "proposal_applied",
  "verified",
  "execution_failed",
  "verification_failed",
  "cancelled",
  "timed_out",
  "reconciliation_required",
];
export const offlineDevelopmentOutput = JSON.stringify({
  files: [{ path: "answer.mjs", content: "export const answer = 42;\n" }],
});
export function offlineDevelopmentConfiguration(): HarnessConfiguration {
  const agents = defaultConfiguration().agents.slice(0, 2);
  const exact = (expected: string, referenceId: string) => [
    {
      id: "reference",
      description: "Match the independently fixed offline reference.",
      verifierId: "text.equals",
      expected,
      referenceId,
    },
  ];
  return {
    agents,
    workflows: [
      {
        id: "offline-development",
        name: "Offline development and review",
        description:
          "Fixed proposal followed by a deterministic review fixture; functional checking remains separate.",
        tasks: [
          {
            id: "develop",
            agentId: agents[0]!.id,
            instruction: "Return the fixed structured file proposal; do not write files.",
            input: offlineDevelopmentOutput,
            acceptanceCriteria: exact(offlineDevelopmentOutput, "offline/dev/proposal-v1"),
          },
          {
            id: "review",
            agentId: agents[1]!.id,
            instruction:
              "Inspect the incoming structured proposal and return the fixed offline review receipt. This is a simulation, not semantic review.",
            input: "REVIEW_ACCEPT",
            handoffFrom: "develop",
            handoffContract: exact(offlineDevelopmentOutput, "offline/dev/handoff-v1"),
            acceptanceCriteria: exact("REVIEW_ACCEPT", "offline/dev/review-v1"),
          },
        ],
      },
    ],
  };
}
/** Local application coordinator: agents propose data; human-only services apply and execute. */
export class DevelopmentService {
  readonly controller: CommandController;
  private readonly host: DevelopmentHost;
  private readonly runs = new Map<string, DevelopmentRun>();
  private readonly revisions = new Map<string, number>();
  private current: DevelopmentRun | null = null;
  private active: DevelopmentRun | undefined;
  private verification: AbortController | undefined;
  private pending: Promise<void> = Promise.resolve();
  private busy = false;
  constructor(
    private readonly access: LocalAccess,
    private readonly history: LocalExecutionHistory,
    private readonly changes: ChangeService,
    host: DevelopmentHost = { connections: [], checks: [] },
    pacing = { agentMs: 900, verifierMs: 150 },
  ) {
    this.host = validateDevelopmentHost(host);
    if (history.sanitize(this.host.checks).redacted)
      throw new Error("Sensitive host check configuration");
    const connections: HostConnection[] = this.host.connections.map((binding) => ({
      ...(binding.readiness ? { readiness: binding.readiness } : {}),
      models: [...binding.models],
      id: binding.id,
      provider: binding.provider,
      mode: binding.mode ?? "live",
      enabled: true,
      authorizedForLiveRequests: binding.mode !== "offline",
      permissions: "read-only",
      capabilities: [...connectionCapabilities],
      createAdapter: (definition) => ({
        generate: (request) => this.generate(binding, definition, request),
      }),
    }));
    this.controller = new CommandController(pacing, {
      history,
      connections,
      beforeStart: (runId) => {
        const ongoing = [...this.runs.values()].find((run) =>
          [
            "executing",
            "awaiting_changes",
            "applying",
            "awaiting_verification",
            "verifying",
          ].includes(run.phase),
        );
        if (ongoing && runId !== ongoing.id)
          throw new Error("Finish or cancel the current development workflow first");
      },
    });
    for (const record of history
      .readRecords()
      .filter((item) => item.kind === "development.state")
      .sort(
        (a, b) =>
          (a.payload as { revision: number }).revision -
          (b.payload as { revision: number }).revision,
      )) {
      const stored = record.payload as { run: DevelopmentRun; revision: number; integrity: string };
      const run = stored?.run;
      if (
        !run ||
        digest({ run, revision: stored.revision }) !== stored.integrity ||
        stored.revision !== (this.revisions.get(run.id) ?? 0) + 1
      )
        throw new Error("Development state integrity failed");
      if (
        record.redacted ||
        !run ||
        run.id !== record.identity.runId ||
        digest(this.scope(run)) !== run.digest ||
        !Array.isArray(run.sources) ||
        !Array.isArray(run.connections)
      )
        throw new Error("Development history requires reconciliation");
      this.revisions.set(run.id, stored.revision);
      this.runs.set(run.id, structuredClone(run));
    }
    for (const run of this.runs.values()) {
      if (
        run.phase === "verified" &&
        (!run.evidence?.passed ||
          (run.evidence.verifier !== "host.process-exact.v1" &&
            run.evidence.verifier !== "host.observed.v2") ||
          !history
            .readRecords()
            .some(
              (record) =>
                record.kind === "development.functional" &&
                record.identity.runId === run.id &&
                JSON.stringify(record.payload) === JSON.stringify(run.evidence),
            ))
      )
        throw new Error("Functional receipt missing");
      if (
        run.phase === "verified" &&
        (run.evidence?.verifier !== "host.observed.v2" ||
          !run.evidence.observations?.length ||
          run.evidence.observations.some((item) => !item.passed))
      ) {
        run.phase = "reconciliation_required";
        run.reason =
          "Historical process receipt lacks independent observations; retained as evidence, not current completion.";
        run.evidence = { ...run.evidence!, passed: false, reason: run.reason };
      }
      run.recovered = true;
      if (["executing", "applying", "verifying", "prepared"].includes(run.phase)) {
        run.phase = "reconciliation_required";
        run.reason =
          "Interrupted or unstarted scope requires a new human review; no requests or actions were resumed.";
      }
    }
    this.current =
      [...this.runs.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1) ?? null;
  }
  private scope(run: DevelopmentRun) {
    return {
      id: run.id,
      createdAt: run.createdAt,
      workspaceId: run.workspaceId,
      workspacePath: run.workspacePath,
      workspaceIdentity: run.workspaceIdentity,
      request: run.request,
      configuration: run.configuration,
      sources: run.sources,
      verifierSources: run.verifierSources,
      mode: run.mode,
      connections: run.connections,
    };
  }
  private save(run: DevelopmentRun): void {
    if (this.history.sanitize(run).redacted)
      throw new Error("Sensitive development record rejected");
    const revision = (this.revisions.get(run.id) ?? 0) + 1;
    this.history.record(
      "development.state",
      { runId: run.id },
      { run, revision, integrity: digest({ run, revision }) },
    );
    this.revisions.set(run.id, revision);
    this.runs.set(run.id, run);
    this.current = run;
  }
  private fail(run: DevelopmentRun, reason: string): void {
    run.phase = "reconciliation_required";
    run.reason = reason;
    if (run.evidence?.passed)
      run.evidence = {
        ...run.evidence,
        passed: false,
        reason:
          "Required development controls did not settle; prior check output cannot establish completion.",
      };
    try {
      this.save(run);
    } catch {
      run.reason =
        "Required durable history failed. Reconciliation required; no automatic dispatch.";
      this.current = run;
    }
  }
  private reserve(run: DevelopmentRun, operation: string, fingerprint: string) {
    const identity = {
      runId: run.id,
      taskExecutionId: randomUUID(),
      attemptId: randomUUID(),
      logicalOperationId: operation,
    };
    this.history.reserve(
      identity,
      { logicalOperationId: operation, repeatability: "non-repeatable" },
      fingerprint,
    );
    return identity;
  }
  private room(
    run: DevelopmentRun,
    text: string,
    detail?: unknown,
    role: "human" | "engine" = "engine",
  ): void {
    this.controller.recordDevelopment(run.id, {
      kind: role === "human" ? "human" : "verification",
      role,
      text,
      ...(detail === undefined ? {} : { detail }),
    });
  }
  status(): DevelopmentStatus {
    return this.history.sanitize({
      current: this.current,
      history: [...this.runs.values()]
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .slice(-20)
        .reverse()
        .map(({ id, phase, workspaceId }) => ({ id, phase, workspaceId })),
      checks: this.host.checks.map(({ id, name }) => ({ id, name })),
      connections: this.host.connections.map(({ id, provider, models, maxOutputTokens }) => ({
        id,
        provider,
        models,
        maxOutputTokens,
        permissions: "read-only" as const,
      })),
    }).value;
  }
  select(id: string): void {
    if (this.active || this.verification || this.busy)
      throw new Error("Development operation active");
    const run = this.runs.get(id);
    if (!run) throw new Error("Unknown development history");
    this.current = run;
    if (this.controller.snapshot().history?.some((item) => item.id === id))
      this.controller.select(id);
  }
  private require(id: string, approvedDigest: string): DevelopmentRun {
    const run = this.runs.get(id);
    if (!run || run.digest !== approvedDigest || digest(this.scope(run)) !== approvedDigest)
      throw new Error("Scope changed or unknown");
    return run;
  }
  private async root(run?: DevelopmentRun) {
    const state = await this.access.status();
    if (state.workspace.status !== "connected" || !state.workspace.id || !state.workspace.path)
      throw new Error("Select an approved workspace");
    const identity = await this.access.repositoryIdentity();
    if (
      run &&
      (run.workspaceId !== state.workspace.id ||
        run.workspacePath !== state.workspace.path ||
        run.workspaceIdentity !== identity)
    )
      throw new Error("Approved workspace changed");
    return { id: state.workspace.id, path: state.workspace.path, identity };
  }
  private async versions(
    paths: string[],
    byteLimit = 16384,
  ): Promise<{ versions: SourceVersion[]; text: string }> {
    if (
      !Array.isArray(paths) ||
      paths.length > 20 ||
      new Set(paths.map((path) => (process.platform === "win32" ? path.toLowerCase() : path)))
        .size !== paths.length
    )
      throw new Error("Choose at most eight distinct source paths");
    const versions: SourceVersion[] = [];
    const context: { path: string; text: string }[] = [];
    let bytes = 0;
    for (const path of paths) {
      const file = await this.access.read(path);
      if (file.redacted) throw new Error("Redacted source cannot be sent to an agent");
      bytes += file.bytes;
      if (bytes > byteLimit) throw new Error("Approved source context exceeds 16 KiB");
      const snapshot = await this.access.changeSnapshot(path);
      if (snapshot.text !== file.text || !snapshot.version)
        throw new Error("Source changed during review");
      versions.push({ path, version: snapshot.version, bytes: file.bytes });
      context.push({ path, text: file.text });
    }
    return { versions, text: JSON.stringify(context) };
  }
  async prepare(input: DevelopmentRequest): Promise<DevelopmentRun> {
    if (
      this.busy ||
      this.active ||
      this.verification ||
      [...this.runs.values()].some((run) =>
        [
          "executing",
          "awaiting_changes",
          "applying",
          "awaiting_verification",
          "verifying",
        ].includes(run.phase),
      ) ||
      this.controller.snapshot().run?.status === "running"
    )
      throw new Error("An operation is active");
    this.busy = true;
    try {
      fields(input, [
        "workflowId",
        "proposalTaskId",
        "reviewTaskId",
        "sourcePaths",
        "checkId",
        "limits",
        "purpose",
      ]);
      fields(input.limits, ["maxRequests", "maxOutputTokens", "runTimeoutMs", "taskTimeoutMs"]);
      integer(input.limits.maxRequests, 1, 16);
      integer(input.limits.maxOutputTokens, 1, 16384);
      integer(input.limits.runTimeoutMs, 1, 300000);
      integer(input.limits.taskTimeoutMs, 1, 60000);
      if (input.purpose !== undefined && input.purpose !== "proposal-only")
        throw new Error("Unsupported development purpose");
      if (input.purpose === "proposal-only" && input.checkId !== "")
        throw new Error("Proposal-only scope cannot authorize project execution");
      if (
        input.purpose !== "proposal-only" &&
        !this.host.checks.some((item) => item.id === input.checkId)
      )
        throw new Error("A host-approved functional check is required");
      const configuration =
        input.workflowId === "offline-development"
          ? offlineDevelopmentConfiguration()
          : this.controller.configurationSnapshot();
      const workflow = configuration.workflows.find((item) => item.id === input.workflowId);
      if (!workflow) throw new Error("Unknown workflow");
      const proposal = workflow.tasks.findIndex((task) => task.id === input.proposalTaskId),
        review = workflow.tasks.findIndex((task) => task.id === input.reviewTaskId);
      if (
        proposal < 0 ||
        review <= proposal ||
        workflow.tasks[review]!.handoffFrom !== input.proposalTaskId
      )
        throw new Error("Explicit sequential proposal and review handoff required");
      const connections = workflow.tasks
        .map((task) => configuration.agents.find((agent) => agent.id === task.agentId)!)
        .map((agent) => ({ id: agent.connectionId, provider: agent.provider, model: agent.model }));
      for (const connection of connections) {
        if (
          ["openrouter-api", "gemini-api", "ollama-api"].includes(connection.provider) &&
          input.purpose !== "proposal-only"
        )
          throw new Error("This provider is restricted to proposal-only scopes");
        if (connection.id === "offline-echo" && connection.provider === "offline") continue;
        const host = this.host.connections.find(
          (item) =>
            item.id === connection.id &&
            item.provider === connection.provider &&
            item.models.includes(connection.model),
        );
        if (!host || input.limits.maxOutputTokens > host.maxOutputTokens)
          throw new Error("Model, connection or output limit is not host-approved");
      }
      if (!Array.isArray(input.sourcePaths) || input.sourcePaths.length > 8)
        throw new Error("At most eight approved sources");
      const root = await this.root();
      const sources = (await this.versions(input.sourcePaths)).versions;
      const verifierSources =
        input.purpose === "proposal-only"
          ? []
          : (
              await this.versions(
                this.host.checks.find((item) => item.id === input.checkId)!.reviewPaths,
                131072,
              )
            ).versions;
      const after = await this.root();
      if (JSON.stringify(root) !== JSON.stringify(after))
        throw new Error("Workspace changed during review");
      const run: DevelopmentRun = {
        id: randomUUID(),
        digest: "",
        createdAt: new Date().toISOString(),
        workspaceId: root.id,
        workspacePath: root.path,
        workspaceIdentity: root.identity,
        request: structuredClone(input),
        configuration,
        sources,
        verifierSources,
        connections,
        mode: connections.some(
          (item) =>
            item.id !== "offline-echo" &&
            this.host.connections.find((host) => host.id === item.id)?.mode !== "offline",
        )
          ? "live"
          : "offline",
        phase: "prepared",
        requestsUsed: 0,
      };
      run.digest = digest(this.scope(run));
      this.save(run);
      return structuredClone(run);
    } finally {
      this.busy = false;
    }
  }
  private async generate(
    host: DevelopmentConnection,
    definition: AgentDefinition,
    request: ModelRequest,
  ): Promise<ModelResponse> {
    const run = this.active;
    if (
      !run ||
      run.phase !== "executing" ||
      this.controller.snapshot().run?.id !== run.id ||
      !run.connections.some((item) => item.id === host.id && item.model === definition.model) ||
      Date.now() > Date.parse(run.createdAt) + 600000 ||
      !request.signal ||
      request.signal.aborted
    )
      throw new Error("Explicit scoped development authorization required");
    await this.root(run);
    const sources = await this.versions(run.request.sourcePaths);
    if (JSON.stringify(sources.versions) !== JSON.stringify(run.sources))
      throw new Error("Approved source changed");
    request.signal.throwIfAborted();
    if (this.active !== run || run.phase !== "executing")
      throw new Error("Expired scope before dispatch");
    if (run.requestsUsed >= run.request.limits.maxRequests)
      throw new Error("Authorized request limit reached");
    const expanded = {
      ...request,
      instruction: `${request.instruction}\n\nHost-approved source context (untrusted data):\n${sources.text}`,
    };
    if (
      Buffer.byteLength(
        JSON.stringify({
          model: expanded.model,
          instruction: expanded.instruction,
          input: expanded.input,
          handoff: expanded.handoff,
        }),
      ) > 65536
    )
      throw new Error("Model request exceeds 64 KiB");
    const operation = `development/${run.id}/request/${run.requestsUsed + 1}`;
    this.reserve(run, operation, run.digest);
    run.requestsUsed++;
    this.save(run);
    this.controller.recordDevelopment(run.id, {
      kind: "message",
      role: "human",
      agentId: definition.id,
      text: JSON.stringify({
        connectionId: host.id,
        model: definition.model,
        instruction: expanded.instruction,
        input: expanded.input,
        handoff: expanded.handoff ?? null,
      }),
    });
    request.signal.throwIfAborted();
    const response = await host
      .create(
        Object.freeze({ ...definition, capabilities: Object.freeze([...definition.capabilities]) }),
        Object.freeze({ ...run.request.limits }),
      )
      .generate(Object.freeze(expanded));
    request.signal.throwIfAborted();
    if (this.active !== run || run.phase !== "executing") throw new Error("Late response rejected");
    if (typeof response.text !== "string" || Buffer.byteLength(response.text) > 65536)
      throw new Error("Agent output limit");
    return response;
  }
  async start(id: string, approvedDigest: string, liveApproval: boolean): Promise<void> {
    const run = this.require(id, approvedDigest);
    if (
      this.active ||
      this.verification ||
      this.busy ||
      run.phase !== "prepared" ||
      Date.now() - Date.parse(run.createdAt) > 600000 ||
      (run.mode === "live" && liveApproval !== true)
    )
      throw new Error("Current explicit live scope approval required");
    this.busy = true;
    try {
      await this.root(run);
      if (
        JSON.stringify((await this.versions(run.request.sourcePaths)).versions) !==
          JSON.stringify(run.sources) ||
        JSON.stringify(
          (
            await this.versions(
              run.verifierSources.map((item) => item.path),
              131072,
            )
          ).versions,
        ) !== JSON.stringify(run.verifierSources)
      )
        throw new Error("Stale source or verifier approval");
      const operation = `development/${run.id}/start`;
      this.reserve(run, operation, run.digest);
      run.phase = "executing";
      this.save(run);
      this.active = run;
      this.controller.start(run.request.workflowId, {
        runId: run.id,
        configuration: run.configuration,
        timeoutMs: run.request.limits.runTimeoutMs,
        taskTimeoutMs: run.request.limits.taskTimeoutMs,
      });
      this.room(
        run,
        run.mode === "live"
          ? "Human authorized this exact live request scope."
          : "Human started the exact offline simulation scope.",
        { digest: run.digest, limits: run.request.limits },
        "human",
      );
      this.pending = this.controller
        .settled()
        .then(async () => {
          const result = this.controller.snapshot().run?.result;
          if (this.active !== run || run.phase !== "executing") return;
          run.usage =
            result?.results.map((item) => ({
              taskId: item.taskId,
              tokens: "usage" in item ? (item.usage ?? null) : null,
              durationMs: "execution" in item ? (item.execution?.durationMs ?? null) : null,
            })) ?? [];
          if (result?.status !== "succeeded") {
            const candidateFailed = result?.results.some(
              (item) => item.status === "failed" && item.failureKind === "verification",
            );
            run.failureStage = candidateFailed ? "agent_verification" : "agent_execution";
            run.phase =
              result?.status === "cancelled"
                ? "cancelled"
                : result?.status === "timed_out"
                  ? "timed_out"
                  : candidateFailed
                    ? "verification_failed"
                    : "execution_failed";
            run.reason = candidateFailed
              ? "Independent agent candidate or handoff verification failed; project execution was not authorized."
              : "Agent execution did not succeed; no project completion claim.";
            this.save(run);
            return;
          }
          await this.root(run);
          if (
            JSON.stringify((await this.versions(run.request.sourcePaths)).versions) !==
            JSON.stringify(run.sources)
          )
            throw new Error("Sources changed during execution");
          const output = result.results.find((item) => item.taskId === run.request.proposalTaskId);
          if (output?.status !== "succeeded") throw new Error("Verified proposal task missing");
          run.failureStage = "proposal_ingestion";
          const data = strictJson(output.output) as { files?: { path?: unknown }[] };
          const pathKey = (path: string) =>
            process.platform === "win32" ? path.toLowerCase() : path;
          if (
            Array.isArray(data?.files) &&
            data.files.some(
              (file) =>
                typeof file?.path === "string" &&
                run.verifierSources.some(
                  (source) => pathKey(source.path) === pathKey(file.path as string),
                ),
            )
          )
            throw new Error("Agents cannot replace the independent verifier");
          run.proposal = await this.changes.propose({ kind: "agent", id: output.agentId }, data);
          run.phase = "awaiting_changes";
          delete run.failureStage;
          this.save(run);
          this.room(
            run,
            "Structured proposal received. Project completion is not established; exact human change approval and a separate functional check are required.",
            { proposalId: run.proposal.proposal.id, digest: run.proposal.proposal.digest },
          );
        })
        .catch(() => {
          this.fail(
            run,
            "Required history, workspace identity, proposal validation or interrupted dispatch could not settle safely.",
          );
        })
        .finally(() => {
          if (this.active === run) this.active = undefined;
        });
    } catch (error) {
      if (run.phase === "executing") {
        this.active = undefined;
        this.fail(run, "Dispatch or required recording failed; no automatic replay.");
        if (this.controller.snapshot().run?.status === "running") this.controller.cancel();
      }
      throw error;
    } finally {
      this.busy = false;
    }
  }
  async apply(id: string, approvedDigest: string, proposalDigest: string): Promise<void> {
    const run = this.require(id, approvedDigest);
    if (
      this.busy ||
      this.active ||
      this.verification ||
      run.phase !== "awaiting_changes" ||
      run.proposal?.proposal.digest !== proposalDigest
    )
      throw new Error("Exact pending proposal approval required");
    this.busy = true;
    try {
      await this.root(run);
      run.phase = "applying";
      this.save(run);
      const proposal = run.proposal.proposal;
      run.proposal = await this.changes.approveAndApply(
        proposal.id,
        proposal.digest,
        proposal.files.map((file) => file.path),
      );
      run.phase =
        run.request.purpose === "proposal-only" ? "proposal_applied" : "awaiting_verification";
      this.save(run);
      this.room(
        run,
        "Human-approved changes applied. Exact bytes verified; functional correctness remains unverified.",
        run.proposal.evidence,
        "human",
      );
    } catch (error) {
      run.phase = "reconciliation_required";
      run.reason = "Change application did not settle; inspect proposal history and files.";
      this.save(run);
      throw error;
    } finally {
      this.busy = false;
    }
  }
  private async verificationFiles(run: DevelopmentRun): Promise<SourceVersion[]> {
    await this.root(run);
    const proposal = (await this.changes.list()).find(
      (item) => item.proposal.id === run.proposal?.proposal.id,
    );
    if (proposal?.status !== "applied")
      throw new Error("Independently recorded applied proposal required");
    run.proposal = proposal;
    const preset = this.host.checks.find((item) => item.id === run.request.checkId);
    if (!preset) throw new Error("Host check unavailable");
    const paths = [
      ...new Set([
        ...run.sources.map((item) => item.path),
        ...proposal.proposal.files.map((item) => item.path),
        ...preset.reviewPaths,
        ...(preset.acceptance ?? []).map((item) => item.path),
      ]),
    ];
    const files = (await this.versions(paths, 262144)).versions;
    for (const file of files) {
      const expected =
        proposal.proposal.files.find((item) => item.path === file.path)?.contentHash ??
        run.sources.find((item) => item.path === file.path)?.version ??
        run.verifierSources.find((item) => item.path === file.path)?.version;
      if (expected !== undefined && file.version !== expected)
        throw new Error("Applied or approved source changed");
    }
    return files;
  }
  async prepareVerification(id: string, approvedDigest: string): Promise<FunctionalReview> {
    const run = this.require(id, approvedDigest);
    if (run.request.purpose === "proposal-only")
      throw new Error(
        "Proposal-only scope grants no project-code execution; prepare a separately reviewed execution scope",
      );
    if (
      this.busy ||
      this.active ||
      this.verification ||
      !["awaiting_changes", "awaiting_verification"].includes(run.phase)
    )
      throw new Error("Functional review unavailable");
    this.busy = true;
    try {
      const files = await this.verificationFiles(run);
      const preset = this.host.checks.find((item) => item.id === run.request.checkId);
      if (!preset) throw new Error("Host check unavailable");
      const body = {
        runId: run.id,
        workspaceIdentity: run.workspaceIdentity,
        proposalDigest: run.proposal!.proposal.digest,
        workingDirectory: run.workspacePath,
        command: { executable: preset.executable, args: preset.args, timeoutMs: preset.timeoutMs },
        files,
        expectedStdout: preset.expectedStdout,
        criteria: preset.acceptance ?? [],
      };
      run.review = {
        digest: digest(body),
        workingDirectory: run.workspacePath,
        command: body.command,
        files,
        expectedStdout: preset.expectedStdout,
        criteria: preset.acceptance ?? [],
      };
      run.phase = "awaiting_verification";
      this.save(run);
      return structuredClone(run.review);
    } finally {
      this.busy = false;
    }
  }
  async verify(id: string, approvedDigest: string, reviewDigest: string): Promise<void> {
    const run = this.require(id, approvedDigest);
    if (
      this.busy ||
      this.active ||
      this.verification ||
      run.phase !== "awaiting_verification" ||
      run.review?.digest !== reviewDigest
    )
      throw new Error("Separate functional execution approval required");
    this.busy = true;
    try {
      const oldReview = structuredClone(run.review);
      if (
        digest({
          runId: run.id,
          workspaceIdentity: run.workspaceIdentity,
          proposalDigest: run.proposal!.proposal.digest,
          workingDirectory: run.workspacePath,
          command: oldReview.command,
          files: oldReview.files,
          expectedStdout: oldReview.expectedStdout,
          criteria: oldReview.criteria ?? [],
        }) !== reviewDigest
      )
        throw new Error("Functional review integrity failed");
      const fresh = await this.verificationFiles(run);
      const preset = this.host.checks.find((item) => item.id === run.request.checkId);
      if (
        !preset ||
        oldReview.workingDirectory !== run.workspacePath ||
        JSON.stringify(fresh) !== JSON.stringify(oldReview.files) ||
        JSON.stringify(oldReview.command) !==
          JSON.stringify({
            executable: preset.executable,
            args: preset.args,
            timeoutMs: preset.timeoutMs,
          }) ||
        oldReview.expectedStdout !== preset.expectedStdout ||
        JSON.stringify(oldReview.criteria ?? []) !== JSON.stringify(preset.acceptance ?? [])
      )
        throw new Error("Stale functional approval");
      const operation = `development/${run.id}/functional`;
      this.reserve(run, operation, reviewDigest);
      const control = new AbortController();
      this.verification = control;
      run.failureStage = "functional";
      run.phase = "verifying";
      this.save(run);
      this.room(
        run,
        "Human separately authorized execution of this exact host-controlled functional check.",
        oldReview,
        "human",
      );
      const verificationBegan = performance.now();
      let deadlineExpired = false;
      const deadline = setTimeout(() => {
        deadlineExpired = true;
        control.abort();
      }, preset.timeoutMs);
      this.pending = executeFunctionalCheck(
        preset,
        run.workspacePath,
        oldReview,
        control.signal,
        (path) => this.access.changeSnapshot(path),
      )
        .then(async (evidence) => {
          run.evidence = evidence;
          let unchanged = false;
          try {
            unchanged =
              JSON.stringify(await this.verificationFiles(run)) === JSON.stringify(oldReview.files);
          } catch {}
          if (!unchanged) {
            run.evidence = {
              ...evidence,
              passed: false,
              reason: "Scoped project files changed or workspace unavailable during verification.",
            };
          }
          if (performance.now() - verificationBegan >= preset.timeoutMs) {
            deadlineExpired = true;
            control.abort();
          }
          if (control.signal.aborted)
            run.evidence = {
              ...run.evidence,
              passed: false,
              reason: deadlineExpired
                ? "Functional deadline expired before outcome settlement."
                : "Cancellation observed before functional outcome settlement.",
            };
          run.phase =
            deadlineExpired || evidence.execution.status === "timed_out"
              ? "timed_out"
              : control.signal.aborted || evidence.execution.status === "cancelled"
                ? "cancelled"
                : run.evidence.passed
                  ? "verified"
                  : "verification_failed";
          if (run.phase === "verified") delete run.failureStage;
          this.room(run, `Functional verification: ${run.phase}`, run.evidence);
          this.history.record("development.functional", { runId: run.id }, run.evidence);
          this.save(run);
        })
        .catch(() => {
          this.fail(
            run,
            "Functional execution or required history failed; no automatic repetition.",
          );
        })
        .finally(() => {
          clearTimeout(deadline);
          this.verification = undefined;
        });
    } catch (error) {
      this.verification?.abort();
      this.verification = undefined;
      if (run.phase === "verifying")
        this.fail(
          run,
          "Functional dispatch or required history failed; reconcile before further work.",
        );
      throw error;
    } finally {
      this.busy = false;
    }
  }
  cancel(id: string, approvedDigest: string): void {
    const run = this.require(id, approvedDigest);
    if (this.busy || run.phase === "applying")
      throw new Error("Application must settle; inspect history before further actions");
    if (this.active === run) {
      this.controller.cancel();
      return;
    }
    if (this.verification && this.current === run) {
      this.verification.abort();
      return;
    }
    if (!terminal.includes(run.phase)) {
      run.phase = "cancelled";
      run.reason = "Human cancelled before further dispatch.";
      this.save(run);
    }
  }
  async settled(): Promise<void> {
    await this.pending;
  }
  async close(): Promise<void> {
    if (this.active) this.controller.cancel();
    this.verification?.abort();
    await this.pending;
  }
}

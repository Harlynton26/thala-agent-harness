import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

export interface ExecutionIdentity {
  readonly runId: string;
  readonly taskExecutionId?: string;
  readonly attemptId?: string;
  readonly logicalOperationId?: string;
}
export interface LogicalOperation {
  readonly logicalOperationId: string;
  readonly repeatability: "repeatable" | "non-repeatable";
}
export interface HistoryRecord {
  readonly version: 1;
  readonly id: string;
  readonly timestamp: string;
  readonly kind: string;
  readonly identity: ExecutionIdentity;
  readonly payload: unknown;
  readonly redacted: boolean;
}
/** Required synchronous audit boundary: any storage error must abort dispatch/handoff. */
export interface ExecutionHistory {
  record(kind: string, identity: ExecutionIdentity, payload: unknown): void;
  reserve(identity: ExecutionIdentity, operation: LogicalOperation, fingerprint: string): void;
}
export interface ExecutionPersistence {
  readonly history: ExecutionHistory;
  /** Host-owned mapping; never accepted from agent output or an untrusted task plan. */
  readonly operations: Readonly<Record<string, LogicalOperation>>;
}
export class OperationBlockedError extends Error {
  constructor(readonly code: "duplicate_operation" | "reconciliation_required") {
    super(
      code === "duplicate_operation"
        ? "Logical operation already reserved; duplicate dispatch blocked"
        : "Logical operation requires reconciliation; automatic dispatch blocked",
    );
  }
}
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function checkedOperation(value: LogicalOperation): LogicalOperation {
  if (
    !value ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.values(Object.getOwnPropertyDescriptors(value)).some((item) => !("value" in item)) ||
    Object.keys(value).some((key) => !["logicalOperationId", "repeatability"].includes(key)) ||
    typeof value.logicalOperationId !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/.test(value.logicalOperationId) ||
    !["repeatable", "non-repeatable"].includes(value.repeatability)
  )
    throw new Error("Invalid host logical operation");
  return Object.freeze({
    logicalOperationId: value.logicalOperationId,
    repeatability: value.repeatability,
  });
}
function identityCheck(value: ExecutionIdentity): void {
  if (
    !value ||
    !uuid.test(value.runId) ||
    (value.taskExecutionId !== undefined && !uuid.test(value.taskExecutionId)) ||
    (value.attemptId !== undefined && !uuid.test(value.attemptId))
  )
    throw new Error("Invalid execution identity");
  if (value.logicalOperationId !== undefined)
    checkedOperation({ logicalOperationId: value.logicalOperationId, repeatability: "repeatable" });
}
/** Local append-only files, exclusive reservations, file fsync. Not a hostile-user sandbox. */
export class LocalExecutionHistory implements ExecutionHistory {
  readonly directory: string;
  private readonly secrets: readonly string[];
  constructor(directory: string, options: { secrets?: readonly string[] } = {}) {
    if (!isAbsolute(directory)) throw new Error("History directory must be explicitly absolute");
    if (
      Object.keys(options).some((key) => key !== "secrets") ||
      (options.secrets !== undefined &&
        (!Array.isArray(options.secrets) ||
          options.secrets.some((item) => typeof item !== "string" || item.length < 4)))
    )
      throw new Error("Invalid history redaction configuration");
    this.directory = resolve(directory);
    // Values are used only to redact in memory; never store an environment snapshot.
    const environmentSecrets = Object.entries(process.env)
      .filter(([key]) =>
        /(?:TOKEN|SECRET|PASSWORD|CREDENTIAL|API[_-]?KEY|PRIVATE[_-]?KEY|ACCESS[_-]?KEY|AUTH|COOKIE|SESSION)/i.test(
          key,
        ),
      )
      .map(([, value]) => value!)
      .filter((value) => value && value.length >= 4);
    this.secrets = Object.freeze(
      [...new Set([...(options.secrets ?? []), ...environmentSecrets])].sort(
        (a, b) => b.length - a.length,
      ),
    );
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    this.checkDirectory(this.directory);
    for (const name of ["records", "operations"]) {
      const path = join(this.directory, name);
      mkdirSync(path, { recursive: true, mode: 0o700 });
      this.checkDirectory(path);
    }
    const format = join(this.directory, "format.json");
    if (!existsSync(format)) {
      try {
        this.writeExclusive(format, { format: "thala-local-history", version: 1 });
      } catch (error) {
        if (!this.isExists(error)) throw error;
      }
    }
    const marker = this.readChecked(format) as { format?: unknown; version?: unknown };
    if (marker.format !== "thala-local-history" || marker.version !== 1)
      throw new Error("Unsupported or corrupt history format");
  }
  private checkDirectory(path: string): void {
    const stat = lstatSync(path);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new Error("History directory is not a regular local directory");
  }
  private isExists(error: unknown): boolean {
    return !!error && typeof error === "object" && "code" in error && error.code === "EEXIST";
  }
  private syncDirectory(path: string): void {
    // Windows does not support fsync on directory handles through Node. File fsync still required.
    if (process.platform === "win32") return;
    const fd = openSync(path, constants.O_RDONLY);
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  }
  private writeExclusive(path: string, value: unknown): void {
    const data = JSON.stringify(value);
    if (Buffer.byteLength(data) > 1_048_576) throw new Error("History record exceeds byte limit");
    const envelope = JSON.stringify({ checksum: digest(data), data }) + "\n";
    const fd = openSync(path, "wx", 0o600);
    try {
      writeFileSync(fd, envelope, "utf8");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    this.syncDirectory(resolve(path, ".."));
  }
  private readChecked(path: string): unknown {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2_097_152)
      throw new Error("Invalid history file");
    const raw = readFileSync(path, "utf8");
    try {
      const envelope = JSON.parse(raw) as { checksum: string; data: string };
      if (
        Object.keys(envelope).sort().join(",") !== "checksum,data" ||
        typeof envelope.data !== "string" ||
        digest(envelope.data) !== envelope.checksum ||
        raw !== JSON.stringify(envelope) + "\n"
      )
        throw new Error();
      const parsed = JSON.parse(envelope.data) as unknown;
      if (JSON.stringify(parsed) !== envelope.data) throw new Error();
      return parsed;
    } catch {
      throw new Error("Corrupt or incomplete history record; reconciliation required");
    }
  }
  private sanitized(value: unknown): { value: unknown; redacted: boolean } {
    let redacted = false;
    const active = new Set<object>();
    const visit = (item: unknown, depth: number): unknown => {
      if (depth > 40) throw new Error("History data nesting exceeds limit");
      if (typeof item === "string") {
        let text = item;
        for (const secret of this.secrets) text = text.split(secret).join("[REDACTED]");
        text = text
          .replace(
            /\b(?:(?:Bearer|Basic)\s+\S+|sk-(?:proj-)?[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16})/gi,
            "[REDACTED]",
          )
          .replace(
            /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g,
            "[REDACTED]",
          )
          .replace(/\b(api[_-]?key|password|secret|token)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]")
          .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[REDACTED]")
          .replace(/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/g, "$1[REDACTED]@");
        redacted ||= text !== item;
        return text;
      }
      if (
        item === null ||
        typeof item === "boolean" ||
        (typeof item === "number" && Number.isFinite(item))
      )
        return item;
      if (typeof item !== "object" || item === undefined || active.has(item))
        throw new Error("History accepts only bounded plain JSON data");
      if (!Array.isArray(item) && ![Object.prototype, null].includes(Object.getPrototypeOf(item)))
        throw new Error("History accepts only plain data");
      active.add(item);
      const out: Record<string, unknown> | unknown[] = Array.isArray(item)
        ? []
        : (Object.create(null) as Record<string, unknown>);
      for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(item))) {
        if (Array.isArray(item) && key === "length") continue;
        if (!("value" in descriptor) || ["__proto__", "constructor", "prototype"].includes(key))
          throw new Error("Unsafe history data");
        if (
          /^(?:authorization|cookie|set-cookie|environment|env|credentials|password|apiKey|api_key|secret|accessToken|refreshToken)$/i.test(
            key,
          )
        ) {
          (out as Record<string, unknown>)[key] = "[REDACTED]";
          redacted = true;
        } else if (descriptor.value !== undefined)
          (out as Record<string, unknown>)[key] = visit(descriptor.value, depth + 1);
      }
      active.delete(item);
      return out;
    };
    return { value: visit(value, 0), redacted };
  }
  record(kind: string, identity: ExecutionIdentity, payload: unknown): void {
    identityCheck(identity);
    if (!/^[a-z][a-z._]{0,63}$/.test(kind)) throw new Error("Invalid history record kind");
    if (payload === undefined || this.sanitized(identity).redacted)
      throw new Error("Invalid or sensitive history identity/payload");
    const clean = this.sanitized({ identity, payload });
    const fields = clean.value as { identity: ExecutionIdentity; payload: unknown };
    const record: HistoryRecord = {
      version: 1,
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      kind,
      ...fields,
      redacted: clean.redacted,
    };
    this.writeExclusive(join(this.directory, "records", `${record.id}.json`), record);
  }
  sanitize<T>(value: T): { value: T; redacted: boolean } {
    const clean = this.sanitized(value);
    return { value: clean.value as T, redacted: clean.redacted };
  }
  readRecords(): readonly HistoryRecord[] {
    return readdirSync(join(this.directory, "records"))
      .sort()
      .map((name) => {
        if (!/^[0-9a-f-]{36}\.json$/.test(name)) throw new Error("Unexpected history file");
        const value = this.readChecked(join(this.directory, "records", name)) as HistoryRecord;
        if (
          !value ||
          value.version !== 1 ||
          !uuid.test(value.id) ||
          name !== `${value.id}.json` ||
          typeof value.kind !== "string" ||
          !/^[a-z][a-z._]{0,63}$/.test(value.kind) ||
          !Object.hasOwn(value, "payload") ||
          typeof value.redacted !== "boolean" ||
          !Number.isFinite(Date.parse(value.timestamp))
        )
          throw new Error("Invalid history record schema");
        identityCheck(value.identity);
        return value;
      });
  }
  reserve(identity: ExecutionIdentity, raw: LogicalOperation, fingerprint: string): void {
    identityCheck(identity);
    const operation = checkedOperation(raw);
    if (this.sanitized(operation).redacted)
      throw new Error("Logical operation identifiers must not contain credentials");
    this.readRecords(); // Corruption is a blocker, never an empty history fallback.
    if (
      identity.logicalOperationId !== operation.logicalOperationId ||
      !identity.taskExecutionId ||
      !identity.attemptId ||
      !/^[a-f0-9]{64}$/.test(fingerprint)
    )
      throw new Error("Incomplete reservation identity");
    if (operation.repeatability === "repeatable") return;
    const path = join(this.directory, "operations", `${digest(operation.logicalOperationId)}.json`);
    // Never interpret an incomplete reservation as free. No automatic deletion or stale lock expiry.
    try {
      this.writeExclusive(path, { version: 1, operation, identity, fingerprint });
    } catch (error) {
      if (!this.isExists(error)) throw error;
      let state: ReturnType<LocalExecutionHistory["inspectOperation"]>;
      try {
        state = this.inspectOperation(operation.logicalOperationId);
      } catch {
        throw new OperationBlockedError("reconciliation_required");
      }
      throw new OperationBlockedError(
        state.state === "recorded_success" &&
        (state.reservation as { fingerprint: string }).fingerprint === fingerprint
          ? "duplicate_operation"
          : "reconciliation_required",
      );
    }
  }
  inspectOperation(logicalOperationId: string): {
    reservation: unknown;
    records: readonly HistoryRecord[];
    state: "recorded_success" | "reconciliation_required";
  } {
    checkedOperation({ logicalOperationId, repeatability: "non-repeatable" });
    const reservation = this.readChecked(
      join(this.directory, "operations", `${digest(logicalOperationId)}.json`),
    ) as {
      version: number;
      operation: LogicalOperation;
      identity: ExecutionIdentity;
      fingerprint: string;
    };
    if (
      reservation.version !== 1 ||
      checkedOperation(reservation.operation).repeatability !== "non-repeatable" ||
      reservation.operation.logicalOperationId !== logicalOperationId ||
      !/^[a-f0-9]{64}$/.test(reservation.fingerprint)
    )
      throw new Error("Invalid reservation");
    identityCheck(reservation.identity);
    if (
      !reservation.identity.attemptId ||
      !reservation.identity.taskExecutionId ||
      reservation.identity.logicalOperationId !== logicalOperationId
    )
      throw new Error("Incomplete reservation identity");
    const allRecords = this.readRecords();
    const records = allRecords.filter(
      (item) => item.identity.attemptId === reservation.identity.attemptId,
    );
    const success = records.some(
      (item) =>
        item.kind === "task.outcome" &&
        (item.payload as { status?: unknown })?.status === "succeeded",
    );
    const revoked =
      records.some((item) => item.kind === "task.acceptance_revoked") ||
      allRecords.some(
        (item) =>
          item.identity.runId === reservation.identity.runId &&
          item.kind === "run.acceptance_revoked",
      );
    const runSettled = allRecords.some(
      (item) => item.identity.runId === reservation.identity.runId && item.kind === "run.closed",
    );
    const required = allRecords.find(
      (item) =>
        item.identity.runId === reservation.identity.runId && item.kind === "verified.required",
    );
    const policy = (required?.payload as { policySha256?: unknown } | undefined)?.policySha256;
    const independentlyClosed =
      !required ||
      (typeof policy === "string" &&
        /^[a-f0-9]{64}$/.test(policy) &&
        allRecords.some((item) => {
          if (
            item.identity.runId !== reservation.identity.runId ||
            item.kind !== "verified.outcome"
          )
            return false;
          const outcome = item.payload as {
            status?: unknown;
            policySha256?: unknown;
            evidence?: unknown;
          };
          return (
            outcome.status === "verified" &&
            outcome.policySha256 === policy &&
            Array.isArray(outcome.evidence) &&
            outcome.evidence.some((value: unknown) => {
              if (!value || typeof value !== "object") return false;
              const receipt = value as {
                runId?: unknown;
                attemptId?: unknown;
                taskExecutionId?: unknown;
                policySha256?: unknown;
              };
              return (
                receipt.runId === reservation.identity.runId &&
                receipt.attemptId === reservation.identity.attemptId &&
                receipt.taskExecutionId === reservation.identity.taskExecutionId &&
                receipt.policySha256 === policy
              );
            })
          );
        }));
    return {
      reservation,
      records,
      state:
        success && !revoked && runSettled && independentlyClosed
          ? "recorded_success"
          : "reconciliation_required",
    };
  }
  reconcile(
    logicalOperationId: string,
    decision: "confirmed-applied" | "confirmed-not-applied" | "unknown",
    evidence: string,
  ): void {
    if (
      !["confirmed-applied", "confirmed-not-applied", "unknown"].includes(decision) ||
      typeof evidence !== "string" ||
      evidence.trim().length < 8
    )
      throw new Error("Explicit reconciliation decision and evidence required");
    const operation = this.inspectOperation(logicalOperationId).reservation as {
      identity: ExecutionIdentity;
    };
    this.record("operation.reconciliation", operation.identity, { decision, evidence });
    // Deliberately does not release a reservation or authorize external execution.
  }
  recovery(): readonly {
    runId: string;
    state: "interrupted_or_active";
    records: readonly HistoryRecord[];
  }[] {
    const records = this.readRecords();
    const runs = [
      ...new Set(
        records.filter((item) => item.kind === "run.prepared").map((item) => item.identity.runId),
      ),
    ];
    return runs
      .filter(
        (runId) =>
          !records.some((item) => item.identity.runId === runId && item.kind === "run.closed"),
      )
      .map((runId) => ({
        runId,
        state: "interrupted_or_active",
        records: records.filter((item) => item.identity.runId === runId),
      }));
  }
}

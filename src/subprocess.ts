import { spawn } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { extname, isAbsolute } from "node:path";
import { performance } from "node:perf_hooks";
import { ExecutionControl, validateTimeout } from "./execution-control.js";
import type { ExecutionOptions, ProcessExecution } from "./types.js";

export interface SubprocessConfig {
  readonly executable: string;
  /** For a deliberately selected script runtime, e.g. node + an absolute JS entrypoint. */
  readonly prefixArgs?: readonly string[];
  readonly workingDirectory: string;
  /** Exact directories, not recursive access grants. Configuration is the host's approval. */
  readonly approvedWorkingDirectories: readonly string[];
  readonly environment?: Readonly<Record<string, string>>;
  readonly inheritEnvironment?: readonly string[];
  readonly maxStdoutBytes?: number;
  readonly maxStderrBytes?: number;
  readonly maxInputBytes?: number;
  readonly timeoutMs?: number;
  readonly terminationGraceMs?: number;
}

export interface SubprocessRequest extends ExecutionOptions {
  readonly args: readonly string[];
  readonly stdin?: string;
}

const safeInherited = ["PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "LANG", "LC_ALL", "TZ"];
function argumentList(value: readonly string[]): readonly string[] {
  if (!Array.isArray(value) || value.length > 256)
    throw new Error("Arguments must be a structured array of at most 256 strings");
  const copy = Array.from(value, (item) => {
    if (typeof item !== "string" || item.includes("\0"))
      throw new Error("Arguments must be strings without NUL bytes");
    return item;
  });
  if (Buffer.byteLength(copy.join("\0")) > 65_536) throw new Error("Argument list exceeds 64 KiB");
  return Object.freeze(copy);
}

function byteLimit(value: number | undefined, fallback: number): number {
  const limit = value ?? fallback;
  if (!Number.isInteger(limit) || limit < 1 || limit > 16_777_216)
    throw new Error("Stream/input limits must be integers from 1 byte to 16 MiB");
  return limit;
}

/** No shell, PATH executable lookup, implicit credential inheritance, or output logging. */
export class SubprocessExecutor {
  readonly workingDirectory: string;
  private readonly executable: string;
  private readonly prefix: readonly string[];
  private readonly environment: Readonly<Record<string, string>>;
  private readonly stdoutLimit: number;
  private readonly stderrLimit: number;
  private readonly inputLimit: number;
  private readonly timeoutMs: number;
  private readonly graceMs: number;

  get initialArguments(): readonly string[] {
    return this.prefix;
  }

  constructor(config: SubprocessConfig) {
    if (
      !config ||
      typeof config.executable !== "string" ||
      !isAbsolute(config.executable) ||
      config.executable.includes("\0")
    )
      throw new Error("Executable must be an explicitly configured absolute path");
    if ([".cmd", ".bat", ".ps1"].includes(extname(config.executable).toLowerCase()))
      throw new Error(
        "Shell wrappers are unsupported; select a native executable or an explicit script runtime",
      );
    if (
      !isAbsolute(config.workingDirectory) ||
      !Array.isArray(config.approvedWorkingDirectories) ||
      !config.approvedWorkingDirectories.length
    )
      throw new Error("An absolute approved working directory is required");
    const approved = Array.from(config.approvedWorkingDirectories, (directory) => {
      if (typeof directory !== "string" || !isAbsolute(directory))
        throw new Error("Approved directories must be absolute");
      const canonical = realpathSync(directory);
      if (!statSync(canonical).isDirectory())
        throw new Error("Approved working directory must be a directory");
      return canonical;
    });
    this.workingDirectory = realpathSync(config.workingDirectory);
    if (!approved.includes(this.workingDirectory))
      throw new Error("Working directory is not explicitly approved");
    this.executable = config.executable;
    this.prefix = argumentList(config.prefixArgs ?? []);
    this.stdoutLimit = byteLimit(config.maxStdoutBytes, 262_144);
    this.stderrLimit = byteLimit(config.maxStderrBytes, 65_536);
    this.inputLimit = byteLimit(config.maxInputBytes, 65_536);
    validateTimeout(config.timeoutMs, "Subprocess timeoutMs");
    validateTimeout(config.terminationGraceMs, "terminationGraceMs");
    this.timeoutMs = config.timeoutMs ?? 60_000;
    this.graceMs = config.terminationGraceMs ?? 200;
    if (this.graceMs > 5_000) throw new Error("Termination grace may not exceed 5000 milliseconds");
    const names = config.inheritEnvironment ?? safeInherited;
    if (
      !Array.isArray(names) ||
      names.some((name) => typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
    )
      throw new Error("Invalid environment allowlist");
    const environment: Record<string, string> = {};
    const selected = new Set(names.map((name) => name.toUpperCase()));
    for (const [name, value] of Object.entries(process.env))
      if (value !== undefined && selected.has(name.toUpperCase())) environment[name] = value;
    for (const [name, value] of Object.entries(config.environment ?? {})) {
      if (
        !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ||
        typeof value !== "string" ||
        value.includes("\0")
      )
        throw new Error("Invalid explicit environment entry");
      // Windows environment names are case-insensitive; never pass duplicate casing.
      for (const existing of Object.keys(environment))
        if (existing.toUpperCase() === name.toUpperCase()) delete environment[existing];
      environment[name] = value;
    }
    this.environment = Object.freeze(environment);
  }

  async execute(request: SubprocessRequest): Promise<ProcessExecution> {
    validateTimeout(request.timeoutMs, "Subprocess request timeoutMs");
    const args = argumentList([...this.prefix, ...argumentList(request.args)]);
    if (request.stdin !== undefined && typeof request.stdin !== "string")
      throw new Error("Subprocess stdin must be a string");
    // Catch ordinary directory retargeting between configuration and launch. This is not OS isolation.
    if (realpathSync(this.workingDirectory) !== this.workingDirectory)
      throw new Error("Approved working directory changed");
    const control = new ExecutionControl(
      { ...request, timeoutMs: request.timeoutMs ?? this.timeoutMs },
      "subprocess",
    );
    const started = performance.now();
    const mode = process.platform === "win32" ? "direct-child" : "process-group";
    const report = (
      status: ProcessExecution["status"],
      extra: Partial<ProcessExecution> = {},
    ): ProcessExecution =>
      Object.freeze({
        kind: "subprocess",
        status,
        stdout: "",
        stderr: "",
        stdoutBytes: 0,
        stderrBytes: 0,
        stdoutTruncated: false,
        stderrTruncated: false,
        exitCode: null,
        exitSignal: null,
        durationMs: Math.max(0, performance.now() - started),
        termination: "not_requested",
        terminationMode: mode,
        ...extra,
      });
    const stopped = control.check();
    if (stopped || Buffer.byteLength(request.stdin ?? "") > this.inputLimit) {
      control.dispose();
      return report(stopped?.status ?? "input_limit");
    }
    return new Promise<ProcessExecution>((resolve) => {
      let child: ReturnType<typeof spawn>;
      let done = false;
      let failure: ProcessExecution["status"] | undefined;
      let errorCode: string | undefined;
      let exitCode: number | null = null;
      let exitSignal: string | null = null;
      let exited = false;
      let terminating = false;
      const timers = new Set<ReturnType<typeof setTimeout>>();
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let stdoutStored = 0;
      let stderrStored = 0;
      const later = (callback: () => void, delay: number): void => {
        if (done) return;
        const timer = setTimeout(() => {
          timers.delete(timer);
          if (!done) callback();
        }, delay);
        timers.add(timer);
      };
      const finish = (): void => {
        if (done) return;
        const stop = control.check();
        done = true;
        failure ??= stop?.status;
        if (terminating && mode === "process-group") kill("SIGKILL");
        for (const timer of timers) clearTimeout(timer);
        timers.clear();
        control.signal.removeEventListener("abort", abort);
        control.dispose();
        child?.stdout?.removeAllListeners("data");
        child?.stderr?.removeAllListeners("data");
        child?.stdin?.destroy();
        child?.stdout?.destroy();
        child?.stderr?.destroy();
        resolve(
          report(failure ?? (exitCode === 0 ? "succeeded" : "nonzero_exit"), {
            stdout: Buffer.concat(stdout).toString("utf8"),
            stderr: Buffer.concat(stderr).toString("utf8"),
            stdoutBytes,
            stderrBytes,
            stdoutTruncated: stdoutBytes > this.stdoutLimit,
            stderrTruncated: stderrBytes > this.stderrLimit,
            exitCode,
            exitSignal,
            termination: terminating ? (exited ? "confirmed" : "unconfirmed") : "not_requested",
            ...(errorCode ? { errorCode } : {}),
          }),
        );
      };
      const kill = (signal: NodeJS.Signals): void => {
        if (!child?.pid) return;
        try {
          if (mode === "process-group") process.kill(-child.pid, signal);
          else child.kill(signal);
        } catch {
          /* Best effort; the termination field never claims an unobserved exit. */
        }
      };
      const terminate = (status: ProcessExecution["status"]): void => {
        if (done) return;
        failure ??= control.check()?.status ?? status;
        if (terminating) return;
        terminating = true;
        kill("SIGTERM");
        later(() => {
          kill("SIGKILL");
          later(
            () => {
              if (!exited) failure = "termination_failed";
              finish();
            },
            Math.max(100, this.graceMs),
          );
        }, this.graceMs);
      };
      const abort = (): void => {
        terminate(control.check()?.status ?? "cancelled");
      };
      const capture = (stream: "stdout" | "stderr", chunk: Buffer): void => {
        if (done) return;
        const chunks = stream === "stdout" ? stdout : stderr;
        const stored = stream === "stdout" ? stdoutStored : stderrStored;
        const limit = stream === "stdout" ? this.stdoutLimit : this.stderrLimit;
        const count = Math.min(chunk.length, Math.max(0, limit - stored));
        if (count) chunks.push(Buffer.from(chunk.subarray(0, count)));
        if (stream === "stdout") {
          stdoutStored += count;
          stdoutBytes += chunk.length;
        } else {
          stderrStored += count;
          stderrBytes += chunk.length;
        }
        if ((stream === "stdout" ? stdoutBytes : stderrBytes) > limit) terminate("output_limit");
      };
      try {
        child = spawn(this.executable, [...args], {
          cwd: this.workingDirectory,
          env: { ...this.environment },
          shell: false,
          windowsHide: true,
          windowsVerbatimArguments: false,
          detached: mode === "process-group",
          stdio: ["pipe", "pipe", "pipe"],
        });
      } catch {
        failure = "spawn_failed";
        errorCode = "SPAWN_THROW";
        finish();
        return;
      }
      child.stdout!.on("data", (chunk: Buffer) => {
        capture("stdout", chunk);
      });
      child.stderr!.on("data", (chunk: Buffer) => {
        capture("stderr", chunk);
      });
      child.stdout!.on("error", () => {
        if (!done) terminate("io_error");
      });
      child.stderr!.on("error", () => {
        if (!done) terminate("io_error");
      });
      child.stdin!.on("error", () => {
        if (!done && !exited && !terminating) terminate("io_error");
      });
      child.once("error", (error: NodeJS.ErrnoException) => {
        failure ??= "spawn_failed";
        errorCode = /^[A-Z0-9_]+$/.test(error.code ?? "") ? error.code : "SPAWN_ERROR";
        finish();
      });
      child.once("exit", (code, signal) => {
        exited = true;
        exitCode = code;
        exitSignal = signal;
        // A descendant may retain inherited pipes after the direct child exits.
        later(() => {
          failure ??= "io_error";
          errorCode = "PIPE_DRAIN_TIMEOUT";
          finish();
        }, 100);
      });
      child.once("close", (code, signal) => {
        exited ||= child.exitCode !== null || child.signalCode !== null;
        exitCode = code;
        exitSignal = signal;
        finish();
      });
      control.signal.addEventListener("abort", abort, { once: true });
      if (control.check()) abort();
      if (!terminating) child.stdin!.end(request.stdin ?? "");
    });
  }
}

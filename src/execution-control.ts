import { performance } from "node:perf_hooks";
import type { ExecutionOptions, Interruption } from "./types.js";

// Native timers clamp larger durations to 1ms. Reject those configurations instead.
export function validateTimeout(value: unknown, name: string): void {
  if (
    value !== undefined &&
    (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 2_147_483_647)
  ) {
    throw new Error(`${name} must be an integer from 0 to 2147483647 milliseconds`);
  }
}

export function validateOptions(options: ExecutionOptions): void {
  if (!options || typeof options !== "object" || Array.isArray(options))
    throw new Error("Execution options must be an object");
  validateTimeout(options.timeoutMs, "timeoutMs");
  if (options.signal !== undefined && !(options.signal instanceof AbortSignal))
    throw new Error("signal must be an AbortSignal");
}

// In-process child scopes inherit exact absolute deadlines, without rounding or resetting budgets.
const controls = new WeakMap<AbortSignal, ExecutionControl>();
export function assertExecutionActive(signal: AbortSignal): void {
  controls.get(signal)?.throwIfStopped();
  signal.throwIfAborted();
}

/** Internal lifecycle guard, shared by orchestration and standalone verification. */
export class ExecutionControl {
  private readonly controller = new AbortController();
  readonly signal = this.controller.signal;
  readonly deadline: number;
  private readonly deadlineScope: Interruption["scope"];
  private readonly parent: ExecutionControl | undefined;
  private readonly upstream: AbortSignal | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private detach: (() => void) | undefined;
  private stopped: Interruption | undefined;
  private stoppedAt = Infinity;

  constructor(
    options: ExecutionOptions,
    private readonly scope: Interruption["scope"],
  ) {
    validateOptions(options);
    this.upstream = options.signal;
    this.parent = options.signal === undefined ? undefined : controls.get(options.signal);
    const ownDeadline =
      options.timeoutMs === undefined ? Infinity : performance.now() + options.timeoutMs;
    const inheritedDeadline = this.parent?.deadline ?? Infinity;
    this.deadline = Math.min(ownDeadline, inheritedDeadline);
    this.deadlineScope =
      ownDeadline < inheritedDeadline ? scope : (this.parent?.deadlineScope ?? scope);
    controls.set(this.signal, this);
    if (this.upstream && !this.upstream.aborted) {
      const abort = (): void => {
        this.check();
      };
      this.upstream.addEventListener("abort", abort, { once: true });
      this.detach = () => {
        this.upstream!.removeEventListener("abort", abort);
      };
    }
    this.check();
    this.arm();
  }

  /** Expiry is checked on resume too, so delayed timers cannot admit late work. */
  check(): Interruption | undefined {
    if (this.stopped) return this.stopped;
    if (this.upstream?.aborted && this.parent?.stopped && this.parent.stoppedAt < this.deadline) {
      // A parent's earlier cancellation stays terminal even if a child is created later.
      this.stop(this.parent.stopped);
    } else if (performance.now() >= this.deadline) {
      this.stop({
        status: "timed_out",
        scope: this.deadlineScope,
        reason: `${this.deadlineScope} deadline exceeded`,
      });
    } else if (this.upstream?.aborted) {
      // Only harness-owned parents can supply timeout classification; caller reasons are opaque.
      this.stop(
        this.parent?.stopped ?? {
          status: "cancelled",
          scope: this.scope,
          reason: "Cancelled by caller",
        },
      );
    }
    return this.stopped;
  }

  throwIfStopped(): void {
    const interruption = this.check();
    if (interruption) throw interruption;
  }

  /** Stops waiting for non-cooperative promises, while consuming their eventual rejection. */
  wait<T>(operation: () => Promise<T>): Promise<T> {
    this.throwIfStopped();
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const finish = (action: () => void): void => {
        if (settled) return;
        settled = true;
        this.signal.removeEventListener("abort", abort);
        action();
      };
      const abort = (): void => {
        finish(() => {
          reject(this.stopped);
        });
      };
      this.signal.addEventListener("abort", abort, { once: true });
      Promise.resolve()
        .then(() => {
          this.throwIfStopped();
          return operation();
        })
        .then(
          (value) => {
            const interruption = this.check();
            finish(() => {
              if (interruption) reject(interruption);
              else resolve(value);
            });
          },
          (error) => {
            const interruption = this.check();
            finish(() => {
              reject(interruption ?? error);
            });
          },
        );
    });
  }

  dispose(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.detach?.();
    this.detach = undefined;
  }

  private stop(interruption: Interruption): void {
    this.stoppedAt = performance.now();
    this.stopped = Object.freeze({ ...interruption });
    this.dispose();
    this.controller.abort(this.stopped);
  }

  private arm(): void {
    if (this.stopped || this.deadline === Infinity) return;
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        if (!this.check()) this.arm(); // Handle an early native timer without changing the deadline.
      },
      Math.max(1, Math.ceil(this.deadline - performance.now())),
    );
  }
}

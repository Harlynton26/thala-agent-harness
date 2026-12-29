import { createHash } from "node:crypto";
import { ExecutionControl } from "../../dist/src/execution-control.js";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const assets = Object.freeze(["app.mjs", "index.html", "model.mjs", "styles.css"] as const);
export const waveLabPolicy = Object.freeze({
  id: "wavelab.behavior.v1",
  absoluteTolerance: 1e-10,
  assets,
});
export type Candidate = Readonly<Record<string, string>>;
export interface WaveLabProbe {
  id: string;
  operation: "displacement" | "speed" | "validate" | "sample-count" | "advance";
  input: unknown;
  expected: number | "reject";
}
const defaults = { amplitude: 1, wavelength: 4, frequency: 0.5, phase: 0 };
export function waveLabProbes(): WaveLabProbe[] {
  const probes: WaveLabProbe[] = [0, 1, 2, 3].map((x, i) => ({
    id: `spatial-${x}`,
    operation: "displacement",
    input: { parameters: defaults, x, t: 0 },
    expected: [0, 1, 0, -1][i]!,
  }));
  probes.push(
    {
      id: "temporal",
      operation: "displacement",
      input: { parameters: defaults, x: 0, t: 0.5 },
      expected: -1,
    },
    {
      id: "phase-90",
      operation: "displacement",
      input: { parameters: { ...defaults, phase: 90 }, x: 0, t: 0 },
      expected: 1,
    },
    {
      id: "phase-360",
      operation: "displacement",
      input: { parameters: { ...defaults, phase: 360 }, x: 0, t: 0 },
      expected: 0,
    },
    {
      id: "zero-amplitude",
      operation: "displacement",
      input: { parameters: { ...defaults, amplitude: 0 }, x: 1, t: 0 },
      expected: 0,
    },
    {
      id: "half-amplitude",
      operation: "displacement",
      input: { parameters: { ...defaults, amplitude: 0.5 }, x: 1, t: 0 },
      expected: 0.5,
    },
    { id: "speed", operation: "speed", input: defaults, expected: 2 },
    {
      id: "translated-phase",
      operation: "displacement",
      input: {
        parameters: { amplitude: 2, wavelength: 8, frequency: 0.25, phase: 90 },
        x: 2,
        t: 1,
      },
      expected: 2,
    },
    {
      id: "max-speed",
      operation: "speed",
      input: { ...defaults, wavelength: 20, frequency: 3 },
      expected: 60,
    },
  );
  for (const [field, values] of Object.entries({
    amplitude: [-1, 2.1, "1", null, NaN, Infinity],
    wavelength: [0, 21, "4"],
    frequency: [0, 3.1, "0.5"],
    phase: [-1, 361, "90"],
  }))
    for (const [i, value] of values.entries())
      probes.push({
        id: `invalid-${field}-${i}`,
        operation: "validate",
        input: { ...defaults, [field]: value },
        expected: "reject",
      });
  probes.push(
    { id: "missing", operation: "validate", input: {}, expected: "reject" },
    {
      id: "negative-time",
      operation: "displacement",
      input: { parameters: defaults, x: 0, t: -1 },
      expected: "reject",
    },
  );
  for (const value of [NaN, Infinity, "0"]) {
    probes.push(
      {
        id: `invalid-x-${String(value)}`,
        operation: "displacement",
        input: { parameters: defaults, x: value, t: 0 },
        expected: "reject",
      },
      {
        id: `invalid-time-${String(value)}`,
        operation: "displacement",
        input: { parameters: defaults, x: 0, t: value },
        expected: "reject",
      },
    );
  }
  for (const count of [1, 1002, 2.5, "241"])
    probes.push({
      id: `invalid-samples-${count}`,
      operation: "sample-count",
      input: { parameters: defaults, t: 0, count },
      expected: "reject",
    });
  probes.push(
    {
      id: "default-samples",
      operation: "sample-count",
      input: { parameters: defaults, t: 0 },
      expected: 241,
    },
    {
      id: "advance-running",
      operation: "advance",
      input: { t: 0, dt: 0.1, running: true },
      expected: 0.1,
    },
    {
      id: "advance-paused",
      operation: "advance",
      input: { t: 0, dt: 0.1, running: false },
      expected: 0,
    },
  );
  for (const dt of [-0.1, 0.2, NaN, Infinity])
    probes.push({
      id: `invalid-step-${String(dt)}`,
      operation: "advance",
      input: { t: 0, dt, running: true },
      expected: "reject",
    });
  return structuredClone(probes);
}
export const waveLabControlCases = Object.freeze([
  "initial-paused",
  "play",
  "pause",
  "step-0.1",
  "reset-defaults",
  "grid-off",
  "invalid-pauses-blocks-retains",
  "hidden-pauses",
  "bounded-animation",
] as const);
/** Host driver observes outside the candidate realm. Never deserialize this interface from agent output. */
export interface WaveLabSession {
  probe(probe: Omit<WaveLabProbe, "expected">, signal: AbortSignal): Promise<unknown>;
  control(id: (typeof waveLabControlCases)[number], signal: AbortSignal): Promise<unknown>;
  build(signal: AbortSignal): Promise<unknown>;
  close(): Promise<void>;
}
/** Only a separately reviewed, host-installed isolation backend may implement this interface. */
export interface WaveLabBoundary {
  readonly id: string;
  readonly policyDigest: string;
  open(candidate: Candidate, signal: AbortSignal): Promise<WaveLabSession>;
}
export interface WaveLabApproval {
  candidateDigest: string;
  policyDigest: string;
  boundaryId: string;
}
export interface WaveLabEvidence {
  status: "passed" | "failed" | "blocked" | "cancelled" | "timed_out";
  candidateDigest: string;
  criteriaId: string;
  criteriaDigest: string;
  boundaryId: string | null;
  durationMs: number;
  checks: {
    id: string;
    passed: boolean;
    reason: string;
    expected?: number | "reject";
    actual?: number | null;
    rejected?: boolean;
  }[];
  reason: string;
}
export function candidateDigest(candidate: Candidate): string {
  if (!candidate || Object.keys(candidate).sort().join("|") !== assets.join("|"))
    throw new Error("Exactly four WaveLab assets required");
  for (const content of Object.values(candidate))
    if (typeof content !== "string" || Buffer.byteLength(content) > 32768)
      throw new Error("Invalid or oversized candidate");
  return hash(JSON.stringify(assets.map((path) => ({ path, hash: hash(candidate[path]!) }))));
}
export const waveLabCriteriaDigest = () =>
  hash(
    JSON.stringify({
      policy: waveLabPolicy,
      probes: waveLabProbes(),
      controls: waveLabControlCases,
    }),
  );
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
function controlPass(id: string, v: unknown): boolean {
  if (!record(v)) return false;
  const parameters = v.parameters;
  const sameDefaults =
    record(parameters) &&
    Object.entries(defaults).every(([key, value]) => parameters[key] === value);
  switch (id) {
    case "initial-paused":
    case "reset-defaults":
      return v.running === false && v.time === 0 && sameDefaults;
    case "play":
      return v.running === true && v.playLabel === "Pause";
    case "pause":
      return v.running === false && v.playLabel === "Play";
    case "step-0.1":
      return (
        typeof v.before === "number" &&
        typeof v.after === "number" &&
        Math.abs(v.after - v.before - 0.1) <= 1e-10 &&
        v.running === false
      );
    case "grid-off":
      return v.gridVisible === false;
    case "invalid-pauses-blocks-retains":
      return (
        v.running === false &&
        v.playBlocked === true &&
        v.stepBlocked === true &&
        typeof v.error === "string" &&
        v.error.length > 0 &&
        v.retainedParameters === true
      );
    case "hidden-pauses":
      return v.running === false && v.hidden === true;
    case "bounded-animation":
      return typeof v.delta === "number" && v.delta >= 0 && v.delta <= 0.05;
    default:
      return false;
  }
}
/** No local fallback, stdout receipt, golden source or agent success flag can pass this verifier. */
export async function verifyWaveLab(
  candidate: Candidate,
  approval: WaveLabApproval,
  boundary: WaveLabBoundary | undefined,
  readCurrent: () => Promise<Candidate>,
  signal: AbortSignal,
  timeoutMs = 30000,
): Promise<WaveLabEvidence> {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000)
    throw new Error("Bounded positive verification deadline required");
  const frozen = Object.freeze({ ...candidate }),
    digest = candidateDigest(frozen),
    criteriaDigest = waveLabCriteriaDigest(),
    started = performance.now();
  const checks: WaveLabEvidence["checks"] = [];
  let outcome: WaveLabEvidence | undefined;
  const evidence = (status: WaveLabEvidence["status"], reason: string): WaveLabEvidence =>
    (outcome = {
      status,
      candidateDigest: digest,
      criteriaId: waveLabPolicy.id,
      criteriaDigest,
      boundaryId: boundary?.id ?? null,
      durationMs: performance.now() - started,
      checks,
      reason,
    });
  if (
    !boundary ||
    !boundary.id ||
    !boundary.policyDigest ||
    approval.boundaryId !== boundary.id ||
    approval.policyDigest !==
      hash(JSON.stringify({ criteriaDigest, boundaryPolicy: boundary.policyDigest })) ||
    approval.candidateDigest !== digest
  )
    return evidence(
      "blocked",
      "Separately approved isolation boundary, criteria and exact candidate required.",
    );
  const control = new ExecutionControl({ signal, timeoutMs }, "verification");
  let session: WaveLabSession | undefined;
  try {
    control.throwIfStopped();
    if (candidateDigest(await control.wait(readCurrent)) !== digest)
      return evidence("blocked", "Candidate changed before execution.");
    session = await control.wait(() =>
      boundary.open(frozen, control.signal).then((value) => {
        if (control.check()) {
          void value.close().catch(() => {});
          control.throwIfStopped();
        }
        return value;
      }),
    );
    for (const probe of waveLabProbes()) {
      const { expected, ...request } = probe;
      const observed = await control.wait(() =>
        session!.probe(structuredClone(request), control.signal),
      );
      const passed =
        record(observed) &&
        (expected === "reject"
          ? observed.rejected === true
          : typeof observed.value === "number" &&
            Number.isFinite(observed.value) &&
            Math.abs(observed.value - expected) <= waveLabPolicy.absoluteTolerance);
      checks.push({
        id: probe.id,
        passed,
        expected,
        actual:
          record(observed) && typeof observed.value === "number" && Number.isFinite(observed.value)
            ? observed.value
            : null,
        rejected: record(observed) && observed.rejected === true,
        reason: passed
          ? "Host-observed behavior matches independent reference."
          : "Missing, invalid or incorrect host observation.",
      });
    }
    for (const id of waveLabControlCases) {
      const observed = await control.wait(() => session!.control(id, control.signal));
      checks.push({
        id,
        passed: controlPass(id, observed),
        reason: "Host driver must observe actual DOM/actions outside the project realm.",
      });
    }
    const built = await control.wait(() => session!.build(control.signal));
    const buildPassed =
      record(built) &&
      built.syntaxValid === true &&
      built.networkResources === false &&
      record(built.assets) &&
      Object.keys(built.assets).sort().join("|") === assets.join("|") &&
      assets.every(
        (path) => (built.assets as Record<string, unknown>)[path] === hash(frozen[path]!),
      );
    checks.push({
      id: "offline-build",
      passed: buildPassed,
      reason:
        "Host-observed syntax checks and exact four built artifact hashes must match tested source.",
    });
    checks.push({
      id: "candidate-unchanged",
      passed: candidateDigest(await control.wait(readCurrent)) === digest,
      reason: "Evidence is bound to the exact candidate before and after execution.",
    });
    control.throwIfStopped();
    return evidence(
      checks.every((item) => item.passed) ? "passed" : "failed",
      "Bounded behavioral coverage only; trusted observer and isolation backend remain part of the trust boundary.",
    );
  } catch {
    const interruption = control.check();
    return evidence(
      interruption?.status === "timed_out"
        ? "timed_out"
        : interruption?.status === "cancelled"
          ? "cancelled"
          : "failed",
      "Verification interrupted, deadline expired or host observation failed; no completion.",
    );
  } finally {
    control.dispose();
    if (session) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let cleaned = false;
      try {
        cleaned = await Promise.race([
          Promise.resolve()
            .then(() => session!.close())
            .then(
              () => true,
              () => false,
            ),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(false), 500);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (outcome && !cleaned) {
        if (outcome.status === "passed") outcome.status = "failed";
        outcome.reason =
          "Isolation cleanup unconfirmed; reconciliation required, no automatic repetition.";
      } else if (outcome) {
        const interruption = control.check();
        if (interruption) {
          outcome.status = interruption.status;
          outcome.reason = "Cancellation or deadline observed before cleanup settled.";
        }
      }
    }
  }
}

import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { SubprocessExecutor } from "../../dist/src/index.js";
import type {
  FunctionalPreset,
  FunctionalEvidence,
  FunctionalReview,
  FunctionalObservation,
} from "./development-contracts.js";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
/** Host observation runs outside project execution; the observer implementation remains trusted. */
export async function executeFunctionalCheck(
  preset: FunctionalPreset,
  workspace: string,
  review: FunctionalReview,
  signal: AbortSignal,
  observe?: (path: string) => Promise<{ text: string | null; version: string | null }>,
): Promise<FunctionalEvidence> {
  preset = structuredClone(preset);
  review = structuredClone(review);
  if (
    workspace !== review.workingDirectory ||
    JSON.stringify(review.command) !==
      JSON.stringify({
        executable: preset.executable,
        args: preset.args,
        timeoutMs: preset.timeoutMs,
      }) ||
    review.expectedStdout !== preset.expectedStdout ||
    JSON.stringify(review.criteria ?? []) !== JSON.stringify(preset.acceptance ?? [])
  )
    throw new Error("Functional execution differs from reviewed command or criteria");
  signal.throwIfAborted();
  const began = performance.now();
  const execution = await new SubprocessExecutor({
    executable: preset.executable,
    workingDirectory: workspace,
    approvedWorkingDirectories: [workspace],
    timeoutMs: preset.timeoutMs,
    maxStdoutBytes: 16384,
    maxStderrBytes: 4096,
    inheritEnvironment: ["SYSTEMROOT", "WINDIR", "TEMP", "TMP"],
  }).execute({ args: preset.args, signal });
  const observations: FunctionalObservation[] = [];
  for (const criterion of preset.acceptance ?? []) {
    let actualHash: string | null = null,
      passed = false;
    try {
      signal.throwIfAborted();
      if (!observe) throw new Error();
      const actual = await observe(criterion.path);
      actualHash = actual.version;
      passed =
        actual.text !== null &&
        actual.text === criterion.expected &&
        actual.version === hash(actual.text) &&
        review.files.some(
          (file) => file.path === criterion.path && file.version === actual.version,
        );
    } catch {}
    observations.push({
      id: criterion.id,
      path: criterion.path,
      referenceId: criterion.referenceId,
      expectedHash: hash(criterion.expected),
      actualHash,
      passed,
      reason: passed
        ? "Exact host-established file bytes observed outside the project process."
        : "Independent observation missing, mismatched, stale, or unavailable.",
      observer: "host.file-equals.v1",
    });
  }
  const commandPassed =
    execution.status === "succeeded" &&
    execution.exitCode === 0 &&
    execution.stdout === preset.expectedStdout &&
    !execution.stdoutTruncated &&
    !execution.stderrTruncated;
  const observed = observations.length > 0 && observations.every((item) => item.passed);
  const passed =
    !signal.aborted && performance.now() - began < preset.timeoutMs && commandPassed && observed;
  return {
    passed,
    reason: passed
      ? "Command contract and independent host file criteria passed; acceptance covers these declared exact bytes only."
      : !observed
        ? "Independent host evidence is missing or unsuccessful; stdout and agent claims cannot establish completion."
        : "Functional command failed, was cancelled, or exceeded its deadline.",
    durationMs: performance.now() - began,
    execution,
    files: review.files,
    reviewDigest: review.digest,
    verifier: "host.observed.v2",
    observations,
  };
}

import type { Snapshot } from "../server/contracts.js";
export function duration(ms: number | undefined): string {
  return ms === undefined ? "—" : `${(Math.max(0, ms) / 1000).toFixed(2)}s`;
}
export function taskState(snapshot: Snapshot, taskId: string): string {
  const run = snapshot.run;
  if (run?.status === "running" && run.boundary?.taskId === taskId) return "awaiting-human";
  const result = run?.result?.results.find((item) => item.taskId === taskId);
  if (result) return result.status === "failed" ? `${result.failureKind}-failed` : result.status;
  const events = run?.events.filter((item) => item.taskId === taskId) ?? [];
  if (events.some((item) => item.type === "task.cancelled")) return "cancelled";
  if (events.some((item) => item.type === "task.timed_out")) return "timed_out";
  if (events.some((item) => item.type === "task.verification_failed")) return "verification-failed";
  if (events.some((item) => item.type === "task.failed")) return "execution-failed";
  if (events.some((item) => item.type === "task.succeeded")) return "succeeded";
  if (events.some((item) => item.type === "task.skipped")) return "skipped";
  return events.some((item) => item.type === "task.started") ? "running" : "registered";
}
export function label(value: string): string {
  const labels: Record<string, string> = {
    proposal_applied: "Proposal applied; functionally unverified",
    prepared: "Awaiting scope approval",
    executing: "Executing",
    awaiting_changes: "Awaiting file approval",
    applying: "Applying approved changes",
    awaiting_verification: "Awaiting functional check",
    verifying: "Verifying",
    verified: "Check passed",
    execution_failed: "Execution failed",
    verification_failed: "Verification failed",
    reconciliation_required: "Reconciliation required",
    registered: "Registered",
    running: "Executing",
    succeeded: "Verified",
    failed: "Failed",
    "verification-failed": "Verification failed",
    "execution-failed": "Execution failed",
    "handoff-failed": "Handoff failed",
    review_required: "Human review required",
    skipped: "Skipped",
    cancelled: "Cancelled",
    timed_out: "Timed out",
    error: "Engine error",
  };
  return value === "awaiting-human" ? "Awaiting human" : (labels[value] ?? value);
}

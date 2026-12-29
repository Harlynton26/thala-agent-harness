import { requireText } from "./registry.js";
import { ExecutionControl } from "./execution-control.js";
import { createHash } from "node:crypto";
import {
  collectionReport,
  deterministicDecision,
  isDeterministic,
  prepareDeterministic,
} from "./deterministic.js";
import type {
  AcceptanceCriterion,
  CriterionResult,
  EvidenceProvenance,
  VerificationOptions,
  VerificationObserver,
  Verification,
  VerificationEvidence,
  Verifier,
  VerifierResult,
} from "./types.js";
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
function snapshot(value: unknown): Record<string, unknown> {
  if (!record(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new Error("Verifier result must be plain data");
  }
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Object.values(descriptors).some((item) => !("value" in item))) {
    throw new Error("Verifier result accessors are unsupported");
  }
  return Object.fromEntries(Object.entries(descriptors).map(([key, item]) => [key, item.value]));
}
/** Reject malformed or evidence-free claims, including truthy non-boolean success. */
function checkedResult(
  value: unknown,
  criterion: AcceptanceCriterion,
  observed: string,
): VerifierResult {
  const raw = snapshot(value);
  if (Object.keys(raw).some((key) => !["passed", "reason", "evidence"].includes(key))) {
    throw new Error("Unsupported verifier result field");
  }
  if (
    typeof raw.passed !== "boolean" ||
    !text(raw.reason) ||
    !Array.isArray(raw.evidence) ||
    raw.evidence.length === 0 ||
    raw.evidence.length > 128
  ) {
    throw new Error("Verifier result requires boolean passed, non-empty reason, and evidence");
  }
  if (
    Object.values(Object.getOwnPropertyDescriptors(raw.evidence)).some((item) => !("value" in item))
  ) {
    throw new Error("Evidence array accessors are unsupported");
  }
  const evidence: VerificationEvidence[] = Array.from(raw.evidence, (entry) => {
    const item = snapshot(entry);
    if (Object.keys(item).some((key) => !["description", "expected", "actual"].includes(key))) {
      throw new Error("Unsupported evidence field");
    }
    if (
      !text(item.description) ||
      typeof item.expected !== "string" ||
      typeof item.actual !== "string"
    ) {
      throw new Error("Evidence requires description and string expected/actual observations");
    }
    if (item.expected !== criterion.expected || item.actual !== observed) {
      throw new Error("Evidence is not bound to the declared reference and observed subject");
    }
    return Object.freeze({
      description: item.description,
      expected: item.expected,
      actual: item.actual,
    });
  });
  return Object.freeze({
    passed: raw.passed,
    reason: raw.reason,
    evidence: Object.freeze(evidence),
  });
}
/** Runs caller-selected verifiers, never agent-provided verification methods. */
export class VerificationEngine {
  private readonly verifiers = new Map<string, Verifier>();
  private readonly observers = new Map<string, VerificationObserver>();
  constructor(verifiers: readonly Verifier[], observers: readonly VerificationObserver[] = []) {
    for (const verifier of verifiers) {
      if (!verifier) {
        throw new Error("Verifier is required");
      }
      requireText(verifier.id, "Verifier id");
      if (typeof verifier.verify !== "function") {
        throw new Error("Verifier must implement verify");
      }
      if (this.verifiers.has(verifier.id)) {
        throw new Error(`Duplicate verifier: ${verifier.id}`);
      }
      this.verifiers.set(
        verifier.id,
        Object.freeze({
          id: verifier.id,
          verify: verifier.verify.bind(verifier),
        }),
      );
    }
    for (const observer of observers) {
      requireText(observer?.id, "Observer id");
      requireText(observer.description, "Observer description");
      if (typeof observer.observe !== "function" || this.observers.has(observer.id)) {
        throw new Error("Invalid or duplicate observer");
      }
      this.observers.set(
        observer.id,
        Object.freeze({
          ...observer,
          observe: observer.observe.bind(observer),
        }),
      );
    }
  }
  /** Validates all criteria without invoking any verifier; freezes a detached snapshot. */
  prepare(criteria: readonly AcceptanceCriterion[]): readonly AcceptanceCriterion[] {
    if (!Array.isArray(criteria) || criteria.length === 0) {
      throw new Error("At least one acceptance criterion is required");
    }
    const seen = new Set<string>();
    return Object.freeze(
      Array.from(criteria, (item) => {
        if (!item) {
          throw new Error("Acceptance criterion is required");
        }
        const criterion = snapshot(item) as unknown as AcceptanceCriterion;
        if (
          Object.keys(criterion).some(
            (key) =>
              ![
                "id",
                "description",
                "verifierId",
                "expected",
                "referenceId",
                "observationId",
                "policy",
              ].includes(key),
          )
        ) {
          throw new Error("Unsupported acceptance criterion field");
        }
        for (const key of ["id", "description", "verifierId", "expected"] as const)
          requireText(criterion[key], `Criterion ${key}`);
        if (seen.has(criterion.id)) {
          throw new Error(`Duplicate criterion: ${criterion.id}`);
        }
        if (!this.verifiers.has(criterion.verifierId)) {
          throw new Error(`Unknown verifier: ${criterion.verifierId}`);
        }
        if (criterion.referenceId !== undefined) {
          requireText(criterion.referenceId, "Reference id");
        }
        if (criterion.observationId !== undefined && !this.observers.has(criterion.observationId)) {
          throw new Error("Unknown independent observation");
        }
        const policy = prepareDeterministic(criterion);
        seen.add(criterion.id);
        return Object.freeze({
          id: criterion.id,
          description: criterion.description,
          verifierId: criterion.verifierId,
          expected: criterion.expected,
          ...(criterion.referenceId === undefined
            ? {}
            : {
                referenceId: criterion.referenceId,
              }),
          ...(criterion.observationId === undefined
            ? {}
            : {
                observationId: criterion.observationId,
              }),
          ...(policy === undefined
            ? {}
            : {
                policy,
              }),
        });
      }),
    );
  }
  /** Independently executable against a candidate output, without an agent or model. */
  async verify(
    criteria: readonly AcceptanceCriterion[],
    output: string,
    options: VerificationOptions = {},
  ): Promise<Verification> {
    const plan = this.prepare(criteria);
    if (typeof output !== "string") {
      throw new Error("Verification output must be a string");
    }
    const captured = snapshot(options) as VerificationOptions;
    if (
      Object.keys(captured).some(
        (key) =>
          ![
            "signal",
            "timeoutMs",
            "requireDeterministic",
            "requireReferences",
            "identity",
            "subject",
          ].includes(key),
      )
    ) {
      throw new Error("Unsupported verification option");
    }
    const {
      requireDeterministic = false,
      requireReferences = false,
      subject = "candidate",
    } = captured;
    if (
      typeof requireDeterministic !== "boolean" ||
      typeof requireReferences !== "boolean" ||
      !["candidate", "handoff"].includes(subject)
    ) {
      throw new Error("Invalid verification requirements");
    }
    let executionIdentity: VerificationOptions["identity"];
    if (captured.identity !== undefined) {
      const raw = snapshot(captured.identity);
      requireText(raw.runId, "Verification run id");
      requireText(raw.taskId, "Verification task id");
      if (raw.sourceTaskId !== undefined) {
        requireText(raw.sourceTaskId, "Source task id");
      }
      executionIdentity = Object.freeze({
        runId: raw.runId as string,
        taskId: raw.taskId as string,
        ...(raw.sourceTaskId === undefined
          ? {}
          : {
              sourceTaskId: raw.sourceTaskId as string,
            }),
      });
    }
    const results: CriterionResult[] = [];
    const observations = new Map<string, Promise<string | undefined>>();
    const hash = (value: string) => createHash("sha256").update(value).digest("hex");
    const control = new ExecutionControl(captured, "verification");
    let interrupted = false;
    try {
      for (const criterion of plan) {
        const identity = {
          criterionId: criterion.id,
          verifierId: criterion.verifierId,
          requirement: criterion,
        };
        const stamp = (
          observed?: string,
          assurance: EvidenceProvenance["assurance"] = "unestablished",
        ): EvidenceProvenance =>
          Object.freeze({
            origin: "engine",
            subject: criterion.observationId ? "observation" : subject,
            observerId: criterion.observationId ?? null,
            candidateSha256: hash(output),
            observedSha256: observed === undefined ? null : hash(observed),
            referenceId: criterion.referenceId ?? null,
            assurance,
            requireDeterministic,
            requireReferences,
            ...(executionIdentity ?? {}),
          });
        if (interrupted) {
          results.push(
            Object.freeze({
              ...identity,
              status: "skipped",
              reason: "Verification was interrupted",
              evidence: Object.freeze([]),
            }),
          );
          continue;
        }
        let errorCode: "verifier_error" | "invalid_result" = "verifier_error";
        let observed: string | undefined = output;
        try {
          control.throwIfStopped();
          if (
            (requireDeterministic &&
              (!isDeterministic(criterion.verifierId) ||
                criterion.verifierId === "text.includes")) ||
            (requireReferences && !criterion.referenceId)
          ) {
            results.push(
              Object.freeze({
                ...identity,
                status: "review_required",
                reason:
                  "Established reference and engine-supported deterministic decision required; human review needed",
                evidence: Object.freeze([]),
                provenance: stamp(),
              }),
            );
            continue;
          }
          if (criterion.observationId) {
            if (!observations.has(criterion.observationId)) {
              observations.set(
                criterion.observationId,
                control.wait(() =>
                  this.observers.get(criterion.observationId!)!.observe(
                    Object.freeze({
                      signal: control.signal,
                      ...(executionIdentity ?? {}),
                    }),
                  ),
                ),
              );
            }
            try {
              observed = await observations.get(criterion.observationId!)!;
              control.throwIfStopped();
            } catch {
              control.throwIfStopped();
              observed = undefined;
            }
            if (typeof observed !== "string") {
              results.push(
                Object.freeze({
                  ...identity,
                  status: "review_required",
                  reason: "Independent observation unavailable; human review needed",
                  evidence: Object.freeze([]),
                  provenance: stamp(),
                }),
              );
              continue;
            }
          }
          const raw: unknown = await control.wait(() =>
            this.verifiers.get(criterion.verifierId)!.verify(
              Object.freeze({
                criterion,
                output: observed!,
                signal: control.signal,
              }),
            ),
          );
          errorCode = "invalid_result";
          const checked = checkedResult(raw, criterion, observed);
          // Registered code may decline a candidate, but cannot counterfeit a built-in approval.
          const independent = deterministicDecision(criterion, observed);
          if (checked.passed && independent === false) {
            throw new Error("Verifier approval contradicts the independent deterministic check");
          }
          control.throwIfStopped();
          const contradictingVeto = requireDeterministic && !checked.passed && independent === true;
          results.push(
            Object.freeze({
              ...identity,
              status: contradictingVeto ? "review_required" : checked.passed ? "passed" : "failed",
              reason: contradictingVeto
                ? "Callback veto conflicts with a matching deterministic reference; human review needed"
                : checked.reason,
              evidence:
                criterion.verifierId === "number.collection"
                  ? Object.freeze([
                      Object.freeze({
                        description: JSON.stringify(collectionReport(criterion, observed)),
                        expected: criterion.expected,
                        actual: observed,
                      }),
                    ])
                  : checked.evidence,
              provenance: stamp(
                observed,
                independent === checked.passed ? "deterministic" : "custom-unattested",
              ),
            }),
          );
        } catch (error) {
          const stop = control.check();
          if (stop) {
            interrupted = true;
            results.push(
              Object.freeze({
                ...identity,
                status: stop.status,
                reason: stop.reason,
                evidence: Object.freeze([]),
              }),
            );
          } else {
            results.push(
              Object.freeze({
                ...identity,
                status: "error",
                errorCode,
                reason:
                  (error instanceof Error ? error.message : String(error)) ||
                  "Verifier threw an error",
                evidence: Object.freeze([]),
                provenance: stamp(observed),
              }),
            );
          }
        }
      }
      const stop = control.check();
      return Object.freeze({
        status:
          stop?.status ??
          (results.every((result) => result.status === "passed")
            ? "passed"
            : results.some((result) => result.status === "failed" || result.status === "error")
              ? "failed"
              : "review_required"),
        criteria: Object.freeze(results),
        ...(stop
          ? {
              interruption: stop,
            }
          : {}),
      });
    } finally {
      control.dispose();
    }
  }
}
/** Pure, case-sensitive checks; criteria must be chosen by the caller. */
export const textEqualsVerifier: Verifier = Object.freeze<Verifier>({
  id: "text.equals",
  async verify({ criterion, output, signal }): Promise<VerifierResult> {
    signal?.throwIfAborted();
    const passed = output === criterion.expected;
    return {
      passed,
      reason: passed ? "Output matches expected text exactly" : "Output differs from expected text",
      evidence: [
        {
          description: "Exact text comparison",
          expected: criterion.expected,
          actual: output,
        },
      ],
    };
  },
});
export const textIncludesVerifier: Verifier = Object.freeze<Verifier>({
  id: "text.includes",
  async verify({ criterion, output, signal }): Promise<VerifierResult> {
    signal?.throwIfAborted();
    const passed = output.includes(criterion.expected);
    return {
      passed,
      reason: passed ? "Output contains required text" : "Output is missing required text",
      evidence: [
        {
          description: "Required text comparison",
          expected: criterion.expected,
          actual: output,
        },
      ],
    };
  },
});

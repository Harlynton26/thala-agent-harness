import { requireText } from "./registry.js";
import { checkedOperation } from "./history.js";
import type { AcceptanceCriterion, OrchestrationPolicy, TaskPolicy, TaskSpec } from "./types.js";
import type { VerificationEngine } from "./verification.js";
function plain(value: unknown, allowed: string[]): void {
  if (
    !value ||
    typeof value !== "object" ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Object.values(Object.getOwnPropertyDescriptors(value)).some((item) => !("value" in item)) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw new Error("Invalid or unsupported host policy field");
}

/** Host-owned requirements are detached before any task or agent can run. */
export class TaskPolicies {
  private readonly tasks = new Map<string, TaskPolicy>();
  private readonly required: boolean;
  constructor(
    private readonly verifier: VerificationEngine,
    policy?: OrchestrationPolicy,
  ) {
    if (policy !== undefined) plain(policy, ["tasks", "requireTaskPolicies"]);
    if (
      policy !== undefined &&
      (!policy ||
        !Array.isArray(policy.tasks) ||
        (policy.requireTaskPolicies !== undefined &&
          typeof policy.requireTaskPolicies !== "boolean"))
    )
      throw new Error("Invalid orchestration policy");
    this.required = policy?.requireTaskPolicies ?? false;
    for (const item of policy?.tasks ?? []) {
      plain(item, ["taskId", "acceptanceCriteria", "requireDeterministic", "handoff", "operation"]);
      requireText(item.taskId, "Policy task id");
      if (
        this.tasks.has(item.taskId) ||
        (item.requireDeterministic !== undefined && typeof item.requireDeterministic !== "boolean")
      )
        throw new Error("Invalid or duplicate task policy");
      const criteria = this.established(item.acceptanceCriteria);
      let handoff: TaskPolicy["handoff"];
      if (item.handoff !== undefined) {
        plain(item.handoff, ["fromTaskId", "acceptanceCriteria"]);
        requireText(item.handoff?.fromTaskId, "Required handoff source");
        handoff = Object.freeze({
          fromTaskId: item.handoff.fromTaskId,
          acceptanceCriteria: this.established(item.handoff.acceptanceCriteria),
        });
      }
      const operation = item.operation === undefined ? undefined : checkedOperation(item.operation);
      this.tasks.set(
        item.taskId,
        Object.freeze({
          taskId: item.taskId,
          acceptanceCriteria: criteria,
          requireDeterministic: item.requireDeterministic ?? true,
          ...(handoff ? { handoff } : {}),
          ...(operation ? { operation } : {}),
        }),
      );
    }
  }
  private established(criteria: readonly AcceptanceCriterion[]): readonly AcceptanceCriterion[] {
    const result = this.verifier.prepare(criteria);
    if (result.some((item) => !item.referenceId))
      throw new Error("Host task policies require established reference identifiers");
    return result;
  }
  private merge(
    plan: readonly AcceptanceCriterion[],
    host: readonly AcceptanceCriterion[],
  ): readonly AcceptanceCriterion[] {
    const result = new Map(plan.map((item) => [item.id, item]));
    for (const item of host) {
      const proposed = result.get(item.id);
      const contract = (criterion: AcceptanceCriterion) =>
        JSON.stringify([
          criterion.verifierId,
          criterion.expected,
          criterion.policy ?? null,
          criterion.observationId ?? null,
        ]);
      if (
        proposed &&
        (contract(proposed) !== contract(item) ||
          (proposed.referenceId !== undefined && proposed.referenceId !== item.referenceId))
      )
        throw new Error("Task criteria conflict with the host acceptance policy");
      result.set(item.id, item);
    }
    return Object.freeze([...result.values()]);
  }
  prepare(task: TaskSpec) {
    const policy = this.tasks.get(task.id);
    if (!policy && this.required) throw new Error("Missing host task policy");
    const acceptanceCriteria = this.merge(
      this.verifier.prepare(task.acceptanceCriteria),
      policy?.acceptanceCriteria ?? [],
    );
    if (policy?.handoff && task.handoffFrom !== policy.handoff.fromTaskId)
      throw new Error("Task is missing or conflicts with its required handoff");
    if (task.handoffContract !== undefined && task.handoffFrom === undefined)
      throw new Error("Handoff contract requires a source");
    const proposed =
      task.handoffContract === undefined ? [] : this.verifier.prepare(task.handoffContract);
    const handoffContract = this.merge(proposed, policy?.handoff?.acceptanceCriteria ?? []);
    return {
      acceptanceCriteria,
      handoffContract,
      requireDeterministic: policy?.requireDeterministic ?? false,
      requireReferences: policy !== undefined,
      operation: policy?.operation,
    };
  }
}

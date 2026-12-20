import { requireText } from './registry.js';
import { ExecutionControl } from './execution-control.js';
import type { AcceptanceCriterion, CriterionResult, ExecutionOptions, Verification, VerificationEvidence, Verifier, VerifierResult } from './types.js';

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

/** Reject malformed or evidence-free claims, including truthy non-boolean success. */
function checkedResult(value: unknown): VerifierResult {
  if (!record(value) || typeof value.passed !== 'boolean' || !text(value.reason)
    || !Array.isArray(value.evidence) || value.evidence.length === 0) {
    throw new Error('Verifier result requires boolean passed, non-empty reason, and evidence');
  }
  const evidence: VerificationEvidence[] = Array.from(value.evidence, item => {
    if (!record(item) || !text(item.description) || typeof item.expected !== 'string' || typeof item.actual !== 'string') {
      throw new Error('Evidence requires description and string expected/actual observations');
    }
    return Object.freeze({ description: item.description, expected: item.expected, actual: item.actual });
  });
  return Object.freeze({ passed: value.passed, reason: value.reason, evidence: Object.freeze(evidence) });
}

/** Runs caller-selected verifiers, never agent-provided verification methods. */
export class VerificationEngine {
  private readonly verifiers = new Map<string, Verifier>();

  constructor(verifiers: readonly Verifier[]) {
    for (const verifier of verifiers) {
      if (!verifier) throw new Error('Verifier is required');
      requireText(verifier.id, 'Verifier id');
      if (typeof verifier.verify !== 'function') throw new Error('Verifier must implement verify');
      if (this.verifiers.has(verifier.id)) throw new Error(`Duplicate verifier: ${verifier.id}`);
      this.verifiers.set(verifier.id, Object.freeze({ id: verifier.id, verify: verifier.verify.bind(verifier) }));
    }
  }

  /** Validates all criteria without invoking any verifier; freezes a detached snapshot. */
  prepare(criteria: readonly AcceptanceCriterion[]): readonly AcceptanceCriterion[] {
    if (!Array.isArray(criteria) || criteria.length === 0) throw new Error('At least one acceptance criterion is required');
    const seen = new Set<string>();
    return Object.freeze(Array.from(criteria, criterion => {
      if (!criterion) throw new Error('Acceptance criterion is required');
      for (const key of ['id', 'description', 'verifierId', 'expected'] as const) requireText(criterion[key], `Criterion ${key}`);
      if (seen.has(criterion.id)) throw new Error(`Duplicate criterion: ${criterion.id}`);
      if (!this.verifiers.has(criterion.verifierId)) throw new Error(`Unknown verifier: ${criterion.verifierId}`);
      seen.add(criterion.id);
      return Object.freeze({ id: criterion.id, description: criterion.description, verifierId: criterion.verifierId, expected: criterion.expected });
    }));
  }

  /** Independently executable against a candidate output, without an agent or model. */
  async verify(criteria: readonly AcceptanceCriterion[], output: string, options: ExecutionOptions = {}): Promise<Verification> {
    const plan = this.prepare(criteria);
    if (typeof output !== 'string') throw new Error('Verification output must be a string');
    const results: CriterionResult[] = [];
    const control = new ExecutionControl(options, 'verification');
    let interrupted = false;
    try {
      for (const criterion of plan) {
        const identity = { criterionId: criterion.id, verifierId: criterion.verifierId };
        if (interrupted) {
          results.push(Object.freeze({ ...identity, status: 'skipped', reason: 'Verification was interrupted', evidence: Object.freeze([]) }));
          continue;
        }
        let errorCode: 'verifier_error' | 'invalid_result' = 'verifier_error';
        try {
          const raw: unknown = await control.wait(() => this.verifiers.get(criterion.verifierId)!.verify(Object.freeze({ criterion, output, signal: control.signal })));
          errorCode = 'invalid_result';
          const checked = checkedResult(raw);
          control.throwIfStopped();
          results.push(Object.freeze({ ...identity, status: checked.passed ? 'passed' : 'failed', reason: checked.reason, evidence: checked.evidence }));
        } catch (error) {
          const stop = control.check();
          if (stop) {
            interrupted = true;
            results.push(Object.freeze({ ...identity, status: stop.status, reason: stop.reason, evidence: Object.freeze([]) }));
          } else {
            results.push(Object.freeze({ ...identity, status: 'error', errorCode, reason: (error instanceof Error ? error.message : String(error)) || 'Verifier threw an error', evidence: Object.freeze([]) }));
          }
        }
      }
      const stop = control.check();
      return Object.freeze({ status: stop?.status ?? (results.every(result => result.status === 'passed') ? 'passed' : 'failed'), criteria: Object.freeze(results), ...(stop ? { interruption: stop } : {}) });
    } finally {
      control.dispose();
    }
  }
}

/** Pure, case-sensitive checks; criteria must be chosen by the caller. */
export const textEqualsVerifier: Verifier = Object.freeze<Verifier>({
  id: 'text.equals',
  async verify({ criterion, output, signal }): Promise<VerifierResult> {
    signal?.throwIfAborted();
    const passed = output === criterion.expected;
    return { passed, reason: passed ? 'Output matches expected text exactly' : 'Output differs from expected text', evidence: [{ description: 'Exact text comparison', expected: criterion.expected, actual: output }] };
  },
});

export const textIncludesVerifier: Verifier = Object.freeze<Verifier>({
  id: 'text.includes',
  async verify({ criterion, output, signal }): Promise<VerifierResult> {
    signal?.throwIfAborted();
    const passed = output.includes(criterion.expected);
    return { passed, reason: passed ? 'Output contains required text' : 'Output is missing required text', evidence: [{ description: 'Required text comparison', expected: criterion.expected, actual: output }] };
  },
});

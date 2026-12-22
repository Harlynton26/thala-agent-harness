import type { Classification, Evaluation, Observation, ReferenceCase } from './types.js';
/** No engine, verifier, provider, or fixture imports: this scorer only applies the fixed reference. */
export function evaluate(reference: ReferenceCase, observation: Observation): Evaluation {
  const classification: Classification = reference.decision === 'accept'
    ? observation.decision === 'accept' ? 'correct_acceptance' : 'false_rejection'
    : observation.decision === 'reject' ? 'correct_rejection' : 'false_acceptance';
  const checks = reference.constraints.map(check => {
    const actual = check.field === 'status' ? observation.status : observation.facts[check.field];
    return { field: check.field, expected: check.expected, actual: actual ?? null,
      passed: check.operator === 'equals' ? actual === check.expected : typeof actual === 'number' && typeof check.expected === 'number' && actual <= check.expected };
  });
  return { classification, checks, meetsReference: !classification.startsWith('false_') && checks.every(check => check.passed) };
}

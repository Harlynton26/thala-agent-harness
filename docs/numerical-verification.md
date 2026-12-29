# Numerical verification

THALA compares host-established references against candidate output or independently observed
text. These bounded comparisons do not establish scientific truth, unit consistency, model
adequacy, or arbitrary program correctness. Domain applications own those policies.

## Closed JSON schema subset

`json.schema` accepts `object`, `array`, `string`, `integer`, `number`, `boolean`, and `null`.
Objects require declared properties, a required-field list, and `additionalProperties: false`.
Strings support enum and code-point length bounds; arrays support one item schema and item-count
bounds. Both numerical types support inclusive minimum/maximum and enumerations. Unknown fields,
unsupported schema types, inverted bounds, and malformed schemas are rejected at preparation.
This is a small schema subset, not a complete JSON Schema implementation.

```json
{
  "type": "object",
  "properties": {
    "magnitude": { "type": "number", "minimum": 0, "maximum": 10 },
    "latitude": { "type": "number", "minimum": -90, "maximum": 90 },
    "longitude": { "type": "number", "minimum": -180, "maximum": 180 },
    "count": { "type": "integer", "minimum": 0 }
  },
  "required": ["magnitude", "latitude", "longitude", "count"],
  "additionalProperties": false
}
```

Candidate `{"magnitude":5.6,"latitude":36.596,"longitude":-82.184,"count":1}` matches.
A fractional count fails. Nested objects and arrays use the same numerical rules.
`-12.75`, `0.873`, and `1.25e-7` are supported number values.

## Precision policy

- JSON numerical tokens retain their exact mathematical decimal value through a round trip:
  parse to a JavaScript number, obtain its shortest decimal text, and compare that decimal
  rational with the original token using BigInt arithmetic. A changed value is rejected.
  Thus `0.1` is supported, but `0.10000000000000001` is rejected. This policy does not claim
  that every accepted decimal is exactly representable in binary floating point.
- JSON numbers must be finite and have magnitude at most `Number.MAX_SAFE_INTEGER`.
  Explicit integer fields additionally require mathematical integer values. `1.0` and `1e2`
  can represent integers; fractional values and unsafe integers cannot.
- Each decimal representation is at most 256 characters, with at most 64 mantissa digits
  (including leading integer zero and trailing fractional zeros), and explicit exponent
  magnitude at most 100. Valid JSON syntax is mandatory. Excess precision, overflow,
  underflow outside these budgets, NaN, Infinity, coercion, and numeric strings are rejected.
- Mathematical zero is unsigned for comparisons: `-0` and `0` compare equally. Alternate
  exact spellings such as `1.250e-7` are permitted within the representation budgets.
- JSON is limited to 65,536 bytes, 8,192 tokens, depth 16, and 128 distinct keys per object.
  Duplicate keys (including escaped equivalents) and reserved keys remain prohibited.
  Schema recursion is limited to depth 12 and 64 properties per object; enums to 128 entries.
- Schemas supplied programmatically to internal `checkedSchema` already contain JavaScript
  numbers; it cannot recover precision lost before the call. Public criteria carry the schema
  as JSON text, which is checked before use.
- Existing scalar `number.close` retains exact-decimal text arithmetic and its existing
  representation limits; it can compare large integers within those text budgets without
  converting operands to JavaScript numbers. Its trim/exponent options remain explicit.

## Shared parser consumers

`strictJson()` remains integer-only by default. Only schema criteria/output and numerical
collections explicitly select decimal mode. Static consumer review covered `src/proposal-http.ts`
(shared HTTP provider proposal handling), `src/openrouter-api.ts`, and command-center
`server.ts`, `local-access.ts`, `git-policy.ts`, `development.ts`, `development-host.ts`,
`definitions.ts`, and `changes.ts`. Their calls retain the default policy. Proposal payload
metadata, approvals, host policies, and bundle ingestion have not gained decimal permissions.
Numerical expected values and tolerance strings in workflow definitions remain strings.
No adapter request, live provider call, or HTTP permission change was needed.

## Ordered arrays and matrices

Register `numericCollectionVerifier` with `VerificationEngine`. Its ID is `number.collection`.
Use a host-owned `NumericCollectionPolicy`; every field is required. The verifier is also
registered in configured workflow backends and the supported `VerifiedOrchestrator` profile.
Existing workflow expected-text size limits still apply (1,024 characters for configuration,
8,192 for the supported profile). Existing observers may impose smaller file limits.

```ts
import { VerificationEngine, numericCollectionVerifier } from 'thala-agent-harness';
import type { AcceptanceCriterion } from 'thala-agent-harness';

const reference: AcceptanceCriterion = {
  id: 'samples',
  description: 'Compare host reference samples',
  verifierId: 'number.collection',
  expected: '[0,-12.75,0.873,1.25e-7]',
  referenceId: 'host-samples-v1',
  policy: {
    kind: 'numeric-collection',
    dimensions: 1,
    absoluteTolerance: '0.000001',
    relativeTolerance: '0.001',
    maxElements: 100,
    maxMismatches: 8,
  },
};
const engine = new VerificationEngine([numericCollectionVerifier]);
const result = await engine.verify([reference], '[0,-12.75,0.873,1.25e-7]', {
  requireDeterministic: true,
  requireReferences: true,
});
```

For a matrix, set `dimensions: 2` and use a rectangular reference such as
`[[1.25,-2],[0,3.5]]`. Rows and columns must match exactly. Comparisons preserve order;
there is no sorting, broadcasting, flattening across mismatched shapes, interpolation,
missing-value imputation, or aggregation-based acceptance. Empty arrays/rows, ragged matrices,
extra dimensions, nulls, strings, booleans, and non-finite/unsupported numbers fail.

Element acceptance is inclusive:

```text
abs(observed - expected) <= max(absoluteTolerance, relativeTolerance * abs(expected))
```

Absolute tolerance must be nonnegative; relative tolerance must lie in [0,1]. Both are exact
decimal strings within the same text budgets. Near zero, choose absolute tolerance explicitly;
a zero reference receives no relative allowance. This is a max policy, not an additive policy.
The host sets `maxElements` in 1..4096 (total scalar elements, including all matrix cells)
and `maxMismatches` in 1..64. Parser budgets can impose a tighter effective size limit.
A full shape/element validation precedes comparison, so shape mismatches compare zero elements.

## Evidence and independence

Existing evidence objects retain `description`, `expected`, and `actual` string fields.
For collections, `description` contains a JSON report with:

| Field | Meaning |
| --- | --- |
| expectedDimensions / observedDimensions | Shape `[length]` or `[rows, columns]`; null if not established |
| elementsCompared / mismatches | Total comparisons and out-of-tolerance elements |
| maxAbsoluteDeviation | Maximum absolute difference, or null without comparisons |
| maxRelativeDeviation | Maximum difference / abs(reference), excluding zero references |
| zeroReferenceElements | Number of compared zero references |
| mismatchDetails | Bounded zero-based locations, expected/observed values, deviations |
| tolerancePolicy / relativeDeviationPolicy | Applied host policy and metric definition |
| passed / error | Final numerical outcome and invalid-input explanation |

Deviation strings are exact reduced fractions, such as `1/5`; zero is `0/1`.
Relative deviation is null at a zero reference, and the maximum is null when all references
are zero or no comparisons occurred. Nonzero near-zero references retain their exact ratios.
Only detail entries are truncated; mismatch counts and maxima cover all compared elements.
On malformed values, shape information that could not be established remains null.

The engine validates evidence binding and independently recomputes built-in decisions. It
replaces collection evidence descriptions with its own computed report, even for a callback
registered under the built-in ID. Empty evidence or forged approval of a failing candidate
cannot pass. Valid references and tolerances are snapshotted before execution; candidates do
not select or modify them. Existing cancellation, provenance, persistence, and human approval
boundaries remain in place. Bounded synchronous comparison does not introduce preemptive
cancellation or guarantee termination of arbitrary custom synchronous callbacks.

## Custom domain verifiers

Implement the exported `Verifier` interface with a distinct ID and register it with the host's
`VerificationEngine`. `verify({ criterion, output, signal })` must honor cancellation and return
an actual boolean `passed`, a nonempty reason, and 1..128 evidence entries. Each entry must
contain a nonempty description and exact copies of `criterion.expected` and observed `output`.
Keep domain policy in a host-established expected string or trusted host closure; arbitrary
new `criterion.policy` kinds are not supported. Do not accept candidate-provided thresholds.

Custom callbacks are trusted application code and are labelled custom/unattested where
appropriate. `requireDeterministic` does not elevate a custom ID into engine-supported proof;
the strict supported profile intentionally excludes arbitrary custom verifiers. Use an
independent observation source for external outcomes, and retain review when evidence is
unavailable. Adding a domain verifier does not expand process, network, file, or approval
permissions. See [verification hardening](verification-hardening.md) and
[verified execution](verified-execution.md) for the remaining trust boundaries.

## Development

See [CONTRIBUTING](../CONTRIBUTING.md) for focused formatting and local commands, and
[manual validation](numerical-validation-powershell.md) for the complete pending validation.

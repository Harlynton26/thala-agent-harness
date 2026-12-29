import assert from 'node:assert/strict';
import test from 'node:test';
import {
    checkedSchema,
    deterministicDecision,
    strictJson,
    numericCollectionVerifier,
} from '../src/deterministic.js';
import { VerificationEngine } from '../src/verification.js';
import { proposalText } from '../src/proposal-http.js';
import type { AcceptanceCriterion, NumericCollectionPolicy } from '../src/types.js';
const schemaCriterion = (schema: unknown): AcceptanceCriterion => ({
    id: 'schema', description: 'Host schema', verifierId: 'json.schema', expected: JSON.stringify(schema),
});
const policy: NumericCollectionPolicy = {
    kind: 'numeric-collection', dimensions: 1, absoluteTolerance: '0.01',
    relativeTolerance: '0.02', maxElements: 100, maxMismatches: 2,
};
const criterion = (expected: string, changes: Partial<NumericCollectionPolicy> = {}): AcceptanceCriterion => ({
    id: 'collection', description: 'Host reference', verifierId: 'number.collection',
    expected, referenceId: 'host-reference-v1', policy: {
        ...policy, ...changes
    },
});
const engine = () => new VerificationEngine([
    numericCollectionVerifier
]);
for (const [label, value] of [
    [
        'magnitude', '5.6'
    ], [
        'latitude', '36.596'
    ], [
        'longitude', '-82.184'
    ],
    [
        'temperature', '-12.75'
    ], [
        'probability', '0.873'
    ], [
        'scientific', '1.25e-7'
    ],
] as const)
    test(`schema decimal ${label}`, () => {
        assert.equal(deterministicDecision(schemaCriterion({
            type: 'number'
        }), value), true);
    });
test('schema decimal bounds and enumeration', () => {
    const c = schemaCriterion({
        type: 'number', minimum: -12.75, maximum: 5.6, enum: [
            -12.75, 5.6
        ]
    });
    assert.equal(deterministicDecision(c, '-12.75'), true);
    assert.equal(deterministicDecision(c, '5.6'), true);
    assert.equal(deterministicDecision(c, '5.6001'), false);
    assert.equal(deterministicDecision(c, '0'), false);
    assert.throws(() => checkedSchema({
        type: 'number', minimum: 0.1, maximum: -0.1
    }));
});
test('schema nested numerical arrays and exact integer fields', () => {
    const c = schemaCriterion({
        type: 'object', properties: {
            samples: {
                type: 'array', items: {
                    type: 'number'
                }
            }, count: {
                type: 'integer'
            },
        }, required: [
            'samples', 'count'
        ], additionalProperties: false
    });
    assert.equal(deterministicDecision(c, '{"samples":[5.6,-82.184,1.25e-7],"count":3}'), true);
    assert.equal(deterministicDecision(c, '{"samples":[5.6],"count":1.1}'), false);
    assert.equal(deterministicDecision(c, '{"samples":[],"count":9007199254740992}'), false);
});
for (const value of [
    'NaN', 'Infinity', '1e309', '1e-101', '01', '+1', '.5', '1.', '1e',
    '0.10000000000000001', '9007199254740993', '1' + '0'.repeat(64), '1 true'
]) {
    test(`schema rejects unsupported representation ${value}`, () => {
        assert.equal(deterministicDecision(schemaCriterion({
            type: 'number'
        }), value), false);
    });
}
test('JSON consumers retain integer policy and parser budgets', () => {
    assert.throws(() => strictJson('{"value":5.6}'));
    assert.throws(() => proposalText('{"value":5.6}'));
    assert.deepEqual(strictJson('{"value":1e2}'), {
        value: 100
    });
    for (const value of [
        '{"a":1,"a":2}', '{"\\u0061":1,"a":2}', '{"__proto__":0}',
        '['.repeat(17) + '0' + ']'.repeat(17), ' '.repeat(65537),
        '[' + '0,'.repeat(4096) + '0]', JSON.stringify(Object.fromEntries(Array.from({
            length: 129
        }, (_, i) => [
            'k' + i, 0
        ])))
    ]) {
        assert.throws(() => strictJson(value, 'decimal'));
    }
});
test('decimal round-trip policy and safe integer boundaries', () => {
    assert.equal(strictJson('0.10000000000000000', 'decimal'), 0.1);
    assert.equal(strictJson('9007199254740991', 'decimal'), Number.MAX_SAFE_INTEGER);
    assert.throws(() => strictJson('9007199254740991.1', 'decimal'));
    assert.throws(() => checkedSchema({
        type: 'number', enum: [
            Infinity
        ]
    }));
    assert.throws(() => checkedSchema({
        type: 'integer', minimum: 0.1
    }));
});
test('collection ordered vector with exact evidence', async () => {
    const c = criterion('[0,-10,1.25e-7]');
    const result = await engine().verify([
        c
    ], '[0.01,-10.2,0]', {
        requireDeterministic: true, requireReferences: true
    });
    assert.equal(result.status, 'passed');
    const report = JSON.parse(result.criteria[0]!.evidence[0]!.description);
    assert.deepEqual(report.expectedDimensions, [
        3
    ]);
    assert.deepEqual(report.observedDimensions, [
        3
    ]);
    assert.equal(report.elementsCompared, 3);
    assert.equal(report.mismatches, 0);
    assert.equal(report.maxAbsoluteDeviation, '1/5');
    assert.equal(report.maxRelativeDeviation, '1/1');
    assert.equal(report.zeroReferenceElements, 1);
});
test('collection matrix mismatch details are bounded and ordered', async () => {
    const c = criterion('[[1,2],[3,4]]', {
        dimensions: 2, absoluteTolerance: '0', relativeTolerance: '0'
    });
    const result = await engine().verify([
        c
    ], '[[2,1],[4,3]]');
    assert.equal(result.status, 'failed');
    const report = JSON.parse(result.criteria[0]!.evidence[0]!.description);
    assert.deepEqual(report.observedDimensions, [
        2, 2
    ]);
    assert.equal(report.elementsCompared, 4);
    assert.equal(report.mismatches, 4);
    assert.equal(report.mismatchDetails.length, 2);
    assert.deepEqual(report.mismatchDetails[1].location, [
        0, 1
    ]);
});
test('collection shape mismatch compares no partial evidence', async () => {
    const result = await engine().verify([
        criterion('[[1,2]]', {
            dimensions: 2
        })
    ], '[[1],[2]]');
    assert.equal(result.status, 'failed');
    const report = JSON.parse(result.criteria[0]!.evidence[0]!.description);
    assert.deepEqual(report.expectedDimensions, [
        1, 2
    ]);
    assert.deepEqual(report.observedDimensions, [
        2, 1
    ]);
    assert.equal(report.elementsCompared, 0);
    assert.equal(report.maxAbsoluteDeviation, null);
});
for (const value of [
    '[]', '[[1]]', '[1,2]', '[null]', '["1"]', '[true]', '[{}]', '[NaN]', '[1e309]', '[0.10000000000000001]', '[1,]'
]) {
    test(`collection rejects malformed vector ${value}`, async () => {
        assert.equal((await engine().verify([
            criterion('[1]')
        ], value)).status, 'failed');
    });
}
for (const value of [
    '[[]]', '[[1],[2,3]]', '[[[1]]]', '[1]', '[[null]]'
]) {
    test(`collection rejects malformed matrix ${value}`, async () => {
        assert.equal((await engine().verify([
            criterion('[[1]]', {
                dimensions: 2
            })
        ], value)).status, 'failed');
    });
}
test('collection zero reference requires absolute tolerance', async () => {
    const c = criterion('[0]', {
        absoluteTolerance: '0', relativeTolerance: '1'
    });
    assert.equal((await engine().verify([
        c
    ], '[0.0000001]')).status, 'failed');
    const result = await engine().verify([
        c
    ], '[0]');
    const report = JSON.parse(result.criteria[0]!.evidence[0]!.description);
    assert.equal(report.maxRelativeDeviation, null);
    assert.equal(result.status, 'passed');
});
test('collection rejects invalid host policies and oversized references', () => {
    for (const changes of [
        {
            maxElements: 0
        }, {
            maxElements: 4097
        }, {
            maxMismatches: 65
        },
        {
            absoluteTolerance: '-1'
        }, {
            relativeTolerance: '1.1'
        }, {
            maxElements: 1.5
        }
    ]) {
        assert.throws(() => engine().prepare([
            criterion('[1]', changes)
        ]));
    }
    assert.throws(() => engine().prepare([
        criterion('[]')
    ]));
    assert.throws(() => engine().prepare([
        criterion('[1,2]', {
            maxElements: 1
        })
    ]));
});
test('collection host policy is detached and forged approvals fail independently', async () => {
    const c = criterion('[1]');
    const prepared = engine().prepare([
        c
    ]);
    assert.ok(Object.isFrozen(prepared[0]!.policy));
    const dishonest = new VerificationEngine([
        {
            id: 'number.collection', async verify({ criterion, output }) {
                return {
                    passed: true, reason: 'forged', evidence: [
                        {
                            description: '{}', expected: criterion.expected, actual: output
                        }
                    ]
                };
            }
        }
    ]);
    assert.equal((await dishonest.verify([
        c
    ], '[2]', {
        requireDeterministic: true
    })).status, 'failed');
});
test('collection empty evidence cannot approve a matching candidate', async () => {
    const dishonest = new VerificationEngine([
        {
            id: 'number.collection', async verify() {
                return {
                    passed: true, reason: 'forged', evidence: []
                };
            }
        }
    ]);
    assert.equal((await dishonest.verify([
        criterion('[1]')
    ], '[1]')).status, 'failed');
});
test('collection cancellation remains authoritative', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await engine().verify([
        criterion('[1]')
    ], '[1]', {
        signal: controller.signal
    });
    assert.equal(result.status, 'cancelled');
});
test('collection matrix exact tolerance boundaries', async () => {
    const c = criterion('[[0,-10],[1.25e-7,5.6]]', {
        dimensions: 2
    });
    assert.equal((await engine().verify([
        c
    ], '[[0.01,-10.2],[0,5.712]]')).status, 'passed');
    assert.equal((await engine().verify([
        c
    ], '[[0.010001,-10.2],[0,5.712]]')).status, 'failed');
    assert.equal((await engine().verify([
        c
    ], '[[0.01,-10.200001],[0,5.712]]')).status, 'failed');
});
test('collection recomputes evidence for a matching custom callback', async () => {
    const custom = new VerificationEngine([
        {
            id: 'number.collection', async verify({ criterion, output }) {
                return {
                    passed: true, reason: 'matching', evidence: [
                        {
                            description: '{}', expected: criterion.expected, actual: output
                        }
                    ]
                };
            }
        }
    ]);
    const result = await custom.verify([
        criterion('[1]')
    ], '[1]', {
        requireDeterministic: true
    });
    assert.equal(result.status, 'passed');
    assert.equal(JSON.parse(result.criteria[0]!.evidence[0]!.description).elementsCompared, 1);
});
for (const output of [
    '[2,1]', '[1,2,3]', '[1]', '[1,2.0000000000000001]'
]) {
    test(`collection ordered reference rejects ${output}`, async () => {
        assert.equal((await engine().verify([
            criterion('[1,2]', {
                absoluteTolerance: '0', relativeTolerance: '0'
            })
        ], output)).status, 'failed');
    });
}
test('collection observed size budget and unknown policy fields fail', async () => {
    assert.equal((await engine().verify([
        criterion('[1]', {
            maxElements: 1
        })
    ], '[1,2]')).status, 'failed');
    assert.throws(() => engine().prepare([
        {
            ...criterion('[1]'), policy: {
                ...policy, extra: 1
            } as NumericCollectionPolicy
        }
    ]));
});

import type {
    AcceptanceCriterion,
    DataSchema,
    NumericPolicy,
    NumericCollectionPolicy,
    TextNormalizationPolicy,
    Verifier,
    VerifierResult,
} from './types.js';
const record = (value: unknown): value is Record<string, unknown> => !!value
    && typeof value === 'object'
    && !Array.isArray(value);
const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const keys = (value: object, allowed: string[]) => {
    if (Object.keys(value).some(key => !allowed.includes(key))) {
        throw new Error('Unsupported policy field');
    }
};
const badKeys = new Set([
    '__proto__', 'constructor', 'prototype'
]);
export function strictJson(text: string, numbers: 'integer' | 'decimal' = 'integer'): unknown {
    if (Buffer.byteLength(text) > 65536) {
        throw new Error('JSON exceeds 65536 bytes');
    }
    const parsed: unknown = JSON.parse(text);
    const stack: {
        keys: Set<string> | null;
        expectingKey: boolean;
    }[] = [];
    const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}\[\]:,]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/g) ?? [];
    if (tokens.length > 8192) {
        throw new Error('JSON exceeds token budget');
    }
    for (const token of tokens) {
        const top = stack.at(-1);
        if (/^-?\d/.test(token)) {
            const exact = decimal(token, false, true);
            if (numbers === 'integer') {
                if (exact.n % exact.d !== 0n
                    || abs(exact.n / exact.d) > BigInt(Number.MAX_SAFE_INTEGER)) {
                    throw new Error('JSON supports exact safe integers only');
                }
            }
            else {
                const value = Number(token);
                const roundTrip = decimal(String(value), false, true);
                if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER ||
                    exact.n * roundTrip.d !== roundTrip.n * exact.d) {
                    throw new Error('JSON number loses decimal precision');
                }
            }
        }
        if (token === '{' || token === '[') {
            stack.push({
                keys: token === '{' ? new Set() : null, expectingKey: token === '{'
            });
            if (stack.length > 16) {
                throw new Error('JSON exceeds depth budget');
            }
        }
        else if (token === '}' || token === ']') {
            stack.pop();
        }
        else if (token === ',' && top?.keys) {
            top.expectingKey = true;
        }
        else if (token.startsWith('"') && top?.keys && top.expectingKey) {
            const key = JSON.parse(token) as string;
            if (badKeys.has(key) || top.keys.has(key) || top.keys.size >= 128) {
                throw new Error('Duplicate, reserved or excessive JSON keys');
            }
            top.keys.add(key);
            top.expectingKey = false;
        }
    }
    return parsed;
}
function schemaNumber(value: unknown, type: string): value is number {
    if (type === 'integer') {
        return Number.isSafeInteger(value);
    }
    if (typeof value !== 'number'
        || !Number.isFinite(value)
        || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
        return false;
    }
    try {
        decimal(String(value), false, true);
        return true;
    }
    catch {
        return false;
    }
}
function bounded(value: unknown): value is number {
    return Number.isSafeInteger(value)
        && (value as number) >= 0
        && (value as number) <= 65536;
}
export function checkedSchema(value: unknown, depth = 0): DataSchema {
    if (depth > 12 || !record(value)) {
        throw new Error('Invalid schema');
    }
    const type = value.type;
    switch (type) {
        case 'object': {
            keys(value, [
                'type', 'properties', 'required', 'additionalProperties'
            ]);
            if (!record(value.properties)
                || Object.keys(value.properties).length > 64
                || value.additionalProperties !== false
                || !Array.isArray(value.required)) {
                throw new Error('Closed object schema required');
            }
            const properties: Record<string, DataSchema> = Object.create(null) as Record<string, DataSchema>;
            for (const [key, child] of Object.entries(value.properties)) {
                if (badKeys.has(key)) {
                    throw new Error('Reserved schema key');
                }
                properties[key] = checkedSchema(child, depth + 1);
            }
            if (value.required.some(key => typeof key !== 'string'
                || !own(properties, key))
                || new Set(value.required).size !== value.required.length) {
                throw new Error('Invalid required schema fields');
            }
            return Object.freeze({
                type, properties: Object.freeze(properties), required: Object.freeze([
                    ...value.required
                ] as string[]), additionalProperties: false
            });
        }
        case 'array': {
            keys(value, [
                'type', 'items', 'minItems', 'maxItems'
            ]);
            if ((value.minItems !== undefined
                && !bounded(value.minItems))
                || (value.maxItems !== undefined
                    && !bounded(value.maxItems))
                || Number(value.minItems ?? 0) > Number(value.maxItems ?? 65536)) {
                throw new Error('Invalid array bounds');
            }
            return Object.freeze({
                type, items: checkedSchema(value.items, depth + 1), ...(value.minItems === undefined ? {} : {
                    minItems: value.minItems as number
                }), ...(value.maxItems === undefined ? {} : {
                    maxItems: value.maxItems as number
                })
            });
        }
        case 'string':
        case 'integer':
        case 'number': {
            const allowed = type === 'string' ? [
                'type', 'enum', 'minLength', 'maxLength'
            ] : [
                'type', 'enum', 'minimum', 'maximum'
            ];
            keys(value, allowed);
            if (value.enum !== undefined
                && (!Array.isArray(value.enum)
                    || !value.enum.length
                    || value.enum.length > 128
                    || value.enum.some(item => type === 'string' ? typeof item !== 'string' : !schemaNumber(item, type)))) {
                throw new Error('Invalid schema enumeration');
            }
            for (const key of allowed.slice(2))
                if (value[key] !== undefined
                    && !(type === 'string' ? bounded(value[key]) : schemaNumber(value[key], type))) {
                    throw new Error('Invalid schema bound');
                }
            const low = type === 'string' ? 'minLength' : 'minimum';
            const high = type === 'string' ? 'maxLength' : 'maximum';
            if (value[low] !== undefined
                && value[high] !== undefined
                && Number(value[low]) > Number(value[high])) {
                throw new Error('Inverted schema bounds');
            }
            return Object.freeze({
                ...value, ...(value.enum ? {
                    enum: Object.freeze([
                        ...(value.enum as unknown[])
                    ])
                } : {})
            }) as unknown as DataSchema;
        }
        case 'boolean':
        case 'null':
            keys(value, [
                'type'
            ]);
            return Object.freeze({
                type
            });
        default: throw new Error('Unsupported schema type');
    }
}
function matches(schema: DataSchema, value: unknown): boolean {
    switch (schema.type) {
        case 'object': return record(value)
            && Object.keys(value).every(key => own(schema.properties, key)
                && matches(schema.properties[key]!, value[key]))
            && schema.required.every(key => own(value, key));
        case 'array': return Array.isArray(value)
            && value.length >= (schema.minItems ?? 0)
            && value.length <= (schema.maxItems ?? 65536)
            && value.every(item => matches(schema.items, item));
        case 'string': {
            if (typeof value !== 'string') {
                return false;
            }
            const length = [
                ...value
            ].length;
            return length >= (schema.minLength ?? 0)
                && length <= (schema.maxLength ?? 65536)
                && (!schema.enum
                    || schema.enum.includes(value));
        }
        case 'number': return schemaNumber(value, 'number')
            && (value as number) >= (schema.minimum ?? -Number.MAX_SAFE_INTEGER)
            && (value as number) <= (schema.maximum ?? Number.MAX_SAFE_INTEGER)
            && (!schema.enum
                || schema.enum.includes(value as number));
        case 'integer': return Number.isSafeInteger(value)
            && (value as number) >= (schema.minimum ?? Number.MIN_SAFE_INTEGER)
            && (value as number) <= (schema.maximum ?? Number.MAX_SAFE_INTEGER)
            && (!schema.enum
                || schema.enum.includes(value as number));
        case 'boolean': return typeof value === 'boolean';
        case 'null': return value === null;
    }
}
type Rational = {
    n: bigint;
    d: bigint;
};
function decimal(text: string, trim: boolean, exponent: boolean): Rational {
    const input = trim ? text.trim() : text;
    const parts = /^(-?)(0|[1-9]\d*)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(input);
    if (!parts || input.length > 256 || (!exponent && parts[4] !== undefined)) {
        throw new Error('Unsupported decimal representation');
    }
    const digits = parts[2]! + (parts[3] ?? '');
    const power = Number(parts[4] ?? 0);
    if (digits.length > 64 || !Number.isInteger(power) || Math.abs(power) > 100) {
        throw new Error('Decimal exceeds precision budget');
    }
    const scale = (parts[3]?.length ?? 0) - power;
    return {
        n: (parts[1] ? -1n : 1n) * BigInt(digits) * 10n ** BigInt(Math.max(0, -scale)), d: 10n ** BigInt(Math.max(0, scale))
    };
}
const abs = (n: bigint) => n < 0n ? -n : n;
function close(expected: string, output: string, policy: NumericPolicy): boolean {
    const e = decimal(expected, policy.trim, policy.allowExponent), a = decimal(output, policy.trim, policy.allowExponent);
    const at = decimal(policy.absoluteTolerance, false, true), rt = decimal(policy.relativeTolerance, false, true);
    const difference = abs(a.n * e.d - e.n * a.d), denominator = a.d * e.d;
    return difference * at.d <= at.n * denominator
        || difference * rt.d * e.d <= rt.n * abs(e.n) * denominator;
}
function normalize(text: string, p: TextNormalizationPolicy): string {
    let value = p.newlines === 'lf' ? text.replace(/\r\n?/g, '\n') : text;
    if (p.unicode === 'NFC') {
        value = value.normalize('NFC');
    }
    if (p.case === 'ascii-insensitive') {
        value = value.replace(/[A-Z]/g, char => char.toLowerCase());
    }
    return p.trim ? value.trim() : value;
}
export function prepareDeterministic(criterion: AcceptanceCriterion): AcceptanceCriterion['policy'] {
    const p = criterion.policy;
    if (p && (![
        Object.prototype, null
    ].includes(Object.getPrototypeOf(p))
        || Object.values(Object.getOwnPropertyDescriptors(p)).some(item => !('value' in item)))) {
        throw new Error('Policy must be plain data');
    }
    if (criterion.verifierId === 'number.collection') {
        checkedCollectionPolicy(p);
        collection(criterion.expected, p);
    }
    else if (criterion.verifierId === 'number.close') {
        if (!p || p.kind !== 'decimal') {
            throw new Error('Explicit decimal policy required');
        }
        keys(p, [
            'kind', 'absoluteTolerance', 'relativeTolerance', 'trim', 'allowExponent'
        ]);
        if (typeof p.trim !== 'boolean'
            || typeof p.allowExponent !== 'boolean'
            || typeof p.absoluteTolerance !== 'string'
            || typeof p.relativeTolerance !== 'string') {
            throw new Error('Invalid decimal policy');
        }
        for (const value of [
            p.absoluteTolerance, p.relativeTolerance
        ])
            if (decimal(value, false, true).n < 0n) {
                throw new Error('Negative tolerance');
            }
        const rel = decimal(p.relativeTolerance, false, true);
        if (rel.n > rel.d) {
            throw new Error('Relative tolerance exceeds one');
        }
        decimal(criterion.expected, p.trim, p.allowExponent);
    }
    else if (criterion.verifierId === 'text.normalized') {
        if (!p || p.kind !== 'text') {
            throw new Error('Explicit text normalization policy required');
        }
        keys(p, [
            'kind', 'trim', 'unicode', 'case', 'newlines'
        ]);
        if (typeof p.trim !== 'boolean' || ![
            'none', 'NFC'
        ].includes(p.unicode) || ![
            'sensitive', 'ascii-insensitive'
        ].includes(p.case) || ![
            'preserve', 'lf'
        ].includes(p.newlines)) {
            throw new Error('Invalid normalization policy');
        }
    }
    else {
        if (p !== undefined) {
            throw new Error('Policy is unsupported for this verifier');
        }
        if (criterion.verifierId === 'json.schema') {
            checkedSchema(strictJson(criterion.expected, 'decimal'));
        }
    }
    return p === undefined ? undefined : Object.freeze({
        ...p
    });
}
export function deterministicDecision(criterion: AcceptanceCriterion, output: string): boolean | undefined {
    switch (criterion.verifierId) {
        case 'text.equals': return output === criterion.expected;
        case 'text.includes': return output.includes(criterion.expected);
        case 'text.normalized': return normalize(output, criterion.policy as TextNormalizationPolicy) === normalize(criterion.expected, criterion.policy as TextNormalizationPolicy);
        case 'number.collection': return collectionReport(criterion, output).passed;
        case 'number.close': try {
            return close(criterion.expected, output, criterion.policy as NumericPolicy);
        }
        catch {
            return false;
        }
        case 'json.schema': try {
            return matches(checkedSchema(strictJson(criterion.expected, 'decimal')), strictJson(output, 'decimal'));
        }
        catch {
            return false;
        }
        default: return undefined;
    }
}
export function isDeterministic(id: string): boolean {
    return [
        'text.equals', 'text.includes', 'text.normalized', 'number.close', 'number.collection', 'json.schema'
    ].includes(id);
}
function builtIn(id: string, description: string): Verifier {
    return Object.freeze<Verifier>({
        id, async verify({ criterion, output, signal }): Promise<VerifierResult> {
            signal?.throwIfAborted();
            prepareDeterministic(criterion);
            const passed = deterministicDecision({
                ...criterion, verifierId: id
            }, output)!;
            return {
                passed, reason: passed ? `${description} passed` : `${description} failed or representation unsupported`, evidence: [
                    {
                        description, expected: criterion.expected, actual: output
                    }
                ]
            };
        }
    });
}
export const numericVerifier = builtIn('number.close', 'Explicit exact-decimal tolerance check');
export const normalizedTextVerifier = builtIn('text.normalized', 'Explicit text normalization check');
export const jsonSchemaVerifier = builtIn('json.schema', 'Bounded closed JSON schema check');
function checkedCollectionPolicy(value: unknown): asserts value is NumericCollectionPolicy {
    if (!record(value) || value.kind !== 'numeric-collection') {
        throw new Error('Explicit collection policy required');
    }
    keys(value, [
        'kind', 'dimensions', 'absoluteTolerance', 'relativeTolerance', 'maxElements', 'maxMismatches'
    ]);
    if (value.dimensions !== 1 && value.dimensions !== 2) {
        throw new Error('Collection dimension must be 1 or 2');
    }
    for (const [key, limit] of [
        [
            'maxElements', 4096
        ], [
            'maxMismatches', 64
        ]
    ] as const) {
        if (!Number.isSafeInteger(value[key])
            || (value[key] as number) < 1
            || (value[key] as number) > limit) {
            throw new Error('Invalid collection budget');
        }
    }
    if (typeof value.absoluteTolerance !== 'string'
        || typeof value.relativeTolerance !== 'string') {
        throw new Error('Explicit decimal tolerances required');
    }
    const absolute = decimal(value.absoluteTolerance, false, true);
    const relative = decimal(value.relativeTolerance, false, true);
    if (absolute.n < 0n || relative.n < 0n || relative.n > relative.d) {
        throw new Error('Invalid collection tolerance');
    }
}
function collection(text: string, policy: NumericCollectionPolicy): {
    shape: number[];
    values: number[];
} {
    const input = strictJson(text, 'decimal');
    if (!Array.isArray(input) || input.length === 0) {
        throw new Error('Nonempty numerical collection required');
    }
    let shape: number[];
    let values: unknown[];
    if (policy.dimensions === 1) {
        shape = [
            input.length
        ];
        values = input;
    }
    else {
        const width = Array.isArray(input[0]) ? input[0].length : 0;
        if (!width || input.some(row => !Array.isArray(row) || row.length !== width)) {
            throw new Error('Nonempty rectangular matrix required');
        }
        shape = [
            input.length, width
        ];
        values = input.flat();
    }
    if (values.length > policy.maxElements
        || values.some(value => !schemaNumber(value, 'number'))) {
        throw new Error('Invalid numerical element or collection budget exceeded');
    }
    return {
        shape, values: values as number[]
    };
}
function greater(left: Rational, right: Rational): boolean {
    return left.n * right.d > right.n * left.d;
}
function fraction(value: Rational): string {
    let a = abs(value.n), b = value.d;
    while (b) {
        const remainder = a % b;
        a = b;
        b = remainder;
    }
    return `${value.n / a}/${value.d / a}`;
}
/** Exact rational metrics avoid rounding evidence and undefined zero-reference ratios. */
export function collectionReport(criterion: AcceptanceCriterion, output: string) {
    const report = {
        expectedDimensions: null as number[] | null,
        observedDimensions: null as number[] | null,
        elementsCompared: 0,
        mismatches: 0,
        maxAbsoluteDeviation: null as string | null,
        maxRelativeDeviation: null as string | null,
        zeroReferenceElements: 0,
        mismatchDetails: [] as {
            location: number[];
            expected: number;
            observed: number;
            absoluteDeviation: string;
            relativeDeviation: string | null;
        }[],
        tolerancePolicy: criterion.policy ?? null,
        relativeDeviationPolicy: 'absolute difference / abs(expected); null for zero reference; exact reduced fractions',
        passed: false,
        error: null as string | null,
    };
    try {
        const policy = criterion.policy;
        checkedCollectionPolicy(policy);
        const expected = collection(criterion.expected, policy);
        report.expectedDimensions = expected.shape;
        const observed = collection(output, policy);
        report.observedDimensions = observed.shape;
        if (expected.shape.some((size, axis) => size !== observed.shape[axis])) {
            throw new Error('Collection shapes differ');
        }
        let maxAbsolute: Rational = {
            n: 0n, d: 1n
        };
        let maxRelative: Rational | null = null;
        const at = decimal(policy.absoluteTolerance, false, true);
        const rt = decimal(policy.relativeTolerance, false, true);
        for (let index = 0; index < expected.values.length; index++) {
            const e = decimal(String(expected.values[index]!), false, true);
            const a = decimal(String(observed.values[index]!), false, true);
            const difference = {
                n: abs(a.n * e.d - e.n * a.d), d: a.d * e.d
            };
            const relative = e.n === 0n ? null : {
                n: difference.n * e.d, d: difference.d * abs(e.n)
            };
            report.elementsCompared++;
            if (e.n === 0n) {
                report.zeroReferenceElements++;
            }
            if (greater(difference, maxAbsolute)) {
                maxAbsolute = difference;
            }
            if (relative && (!maxRelative || greater(relative, maxRelative))) {
                maxRelative = relative;
            }
            // The same max(absTol, relTol * abs(expected)) policy as number.close.
            if (greater(difference, at) && (!relative || greater(relative, rt))) {
                report.mismatches++;
                if (report.mismatchDetails.length < policy.maxMismatches) {
                    report.mismatchDetails.push({
                        location: policy.dimensions === 1 ? [
                            index
                        ] : [
                            Math.floor(index / expected.shape[1]!), index % expected.shape[1]!
                        ],
                        expected: expected.values[index]!, observed: observed.values[index]!,
                        absoluteDeviation: fraction(difference), relativeDeviation: relative ? fraction(relative) : null,
                    });
                }
            }
        }
        report.maxAbsoluteDeviation = fraction(maxAbsolute);
        report.maxRelativeDeviation = maxRelative ? fraction(maxRelative) : null;
        report.passed = report.elementsCompared > 0 && report.mismatches === 0;
    }
    catch (error) {
        report.error = error instanceof Error ? error.message : 'Unsupported numerical collection';
    }
    return report;
}
export const numericCollectionVerifier: Verifier = Object.freeze<Verifier>({
    id: 'number.collection',
    async verify({ criterion, output, signal }): Promise<VerifierResult> {
        signal?.throwIfAborted();
        prepareDeterministic({
            ...criterion, verifierId: 'number.collection'
        });
        const report = collectionReport(criterion, output);
        signal?.throwIfAborted();
        return {
            passed: report.passed,
            reason: report.passed ? 'Numerical collection comparison passed' : 'Numerical collection comparison failed',
            evidence: [
                {
                    description: JSON.stringify(report), expected: criterion.expected, actual: output
                }
            ],
        };
    },
});

import { createHash, randomUUID } from 'node:crypto';
import {
    validateConfiguration,
    VerificationEngine,
    textEqualsVerifier,
    numericVerifier,
    numericCollectionVerifier,
    normalizedTextVerifier,
    jsonSchemaVerifier,
    connectionCapabilities,
} from '../../dist/src/index.js';
import { strictJson } from '../../dist/src/deterministic.js';
import type {
    HarnessConfiguration,
    HostConnection,
    LocalExecutionHistory,
} from '../../dist/src/index.js';
export interface DefinitionBundle {
    format: 'thala.definitions';
    schemaVersion: 1;
    id: string;
    name: string;
    version: string;
    configuration: HarnessConfiguration;
    teams: {
        id: string;
        name: string;
        agentIds: string[];
    }[];
}
export interface DefinitionCompatibility {
    agentId: string;
    status: 'supported' | 'unconfigured' | 'incompatible';
    reason: string;
    mode: 'offline' | 'live' | 'unknown';
}
export interface DefinitionPreview {
    bundle: DefinitionBundle;
    digest: string;
    mode: 'store' | 'activate';
    compatibility: DefinitionCompatibility[];
    replacesConfiguration: boolean;
    revision: number;
    stored: boolean;
}
export interface DefinitionList {
    revision: number;
    items: {
        id: string;
        name: string;
        version: string;
        agents: number;
        teams: number;
        workflows: number;
        agentSummaries?: Omit<HarnessConfiguration['agents'][number], 'instructions' | 'capabilities'>[];
        teamSummaries?: DefinitionBundle['teams'];
    }[];
}
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const id = (v: unknown) => typeof v === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(v);
function fields(v: unknown, keys: string[]): asserts v is Record<string, unknown> {
    if (!v
        || typeof v !== 'object'
        || Array.isArray(v)
        || ![
            Object.prototype, null
        ].includes(Object.getPrototypeOf(v))
        || Object.values(Object.getOwnPropertyDescriptors(v)).some(x => !('value' in x))
        || Object.keys(v).some(k => !keys.includes(k))) {
        throw Error('Unsupported definition field. Credentials, commands and authority are not portable.');
    }
}
export function validateDefinition(text: string): DefinitionBundle {
    if (typeof text !== 'string' || Buffer.byteLength(text) > 32768) {
        throw Error('Definition exceeds 32 KiB');
    }
    let v: unknown = strictJson(text);
    if (v && typeof v === 'object' && !Array.isArray(v)) {
        const input = v as Record<string, unknown>;
        if (input.format === 'thala.agent') {
            fields(input, [
                'format', 'schemaVersion', 'id', 'name', 'version', 'agent'
            ]);
            if (input.schemaVersion !== 1) {
                throw Error('Unsupported agent schema');
            }
            v = {
                format: 'thala.definitions', schemaVersion: 1, id: input.id, name: input.name, version: input.version, configuration: {
                    agents: [
                        input.agent
                    ], workflows: []
                }, teams: []
            };
        }
        else if (input.format === 'thala.team') {
            fields(input, [
                'format', 'schemaVersion', 'id', 'name', 'version', 'agents', 'team'
            ]);
            if (input.schemaVersion !== 1) {
                throw Error('Unsupported team schema');
            }
            v = {
                format: 'thala.definitions', schemaVersion: 1, id: input.id, name: input.name, version: input.version, configuration: {
                    agents: input.agents, workflows: []
                }, teams: [
                    input.team
                ]
            };
        }
        else if (input.format === undefined && input.connectionId !== undefined) {
            fields(input, [
                'id', 'name', 'role', 'instructions', 'provider', 'connectionId', 'model', 'capabilities'
            ]);
            v = {
                format: 'thala.definitions', schemaVersion: 1, id: input.id, name: input.name, version: '1.0.0', configuration: {
                    agents: [
                        input
                    ], workflows: []
                }, teams: []
            };
        }
    }
    fields(v, [
        'format', 'schemaVersion', 'id', 'name', 'version', 'configuration', 'teams'
    ]);
    if (v.format !== 'thala.definitions'
        || v.schemaVersion !== 1
        || !id(v.id)
        || typeof v.name !== 'string'
        || !v.name.trim()
        || v.name.length > 80
        || typeof v.version !== 'string'
        || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v.version)) {
        throw Error('Expected THALA definitions schema 1 with an ID, name and major.minor.patch version');
    }
    fields(v.configuration, [
        'agents', 'workflows'
    ]);
    const c = v.configuration;
    if (!Array.isArray(c.agents)
        || !c.agents.length
        || !Array.isArray(c.workflows)
        || c.workflows.length > 8) {
        throw Error('Include agents and a workflows array (empty for agent/team definitions)');
    }
    const bindings: HostConnection[] = [];
    for (const a of c.agents) {
        fields(a, [
            'id', 'name', 'role', 'instructions', 'provider', 'connectionId', 'model', 'capabilities'
        ]);
        if (!id(a.provider) || !id(a.connectionId)) {
            throw Error('Invalid provider or connection ID');
        }
        const existing = bindings.find(x => x.id === a.connectionId);
        if (existing && existing.provider !== a.provider) {
            throw Error('Conflicting connection references');
        }
        if (!existing) {
            bindings.push({
                id: a.connectionId as string, provider: a.provider as string, mode: 'offline', enabled: true, permissions: 'read-only', capabilities: connectionCapabilities, createAdapter() { throw Error('Definition validation never executes adapters'); }
            });
        }
    }
    for (const w of c.workflows) {
        if (w && typeof w === 'object' && 'tasks' in w && Array.isArray(w.tasks)) {
            for (const t of w.tasks) {
                if (!t || typeof t !== 'object') {
                    continue;
                }
                for (const k of [
                    'acceptanceCriteria', 'handoffContract'
                ])
                    if (Array.isArray(t[k])) {
                        for (const criterion of t[k])
                            fields(criterion, [
                                'id', 'description', 'verifierId', 'expected', 'referenceId'
                            ]);
                    }
            }
        }
    }
    const validationOnly = c.workflows.length ? c.workflows : [
        {
            id: 'definition-validation', name: 'Validation only', description: '', tasks: [
                {
                    id: 'validation', agentId: c.agents[0]?.id, instruction: 'Never dispatched', input: '', acceptanceCriteria: [
                        {
                            id: 'shape', description: 'Internal shape validation only', verifierId: 'text.equals', expected: 'shape', referenceId: 'internal/shape'
                        }
                    ]
                }
            ]
        }
    ];
    try {
        validateConfiguration({
            agents: c.agents, workflows: validationOnly
        }, bindings, new VerificationEngine([
            textEqualsVerifier, numericVerifier, numericCollectionVerifier, normalizedTextVerifier, jsonSchemaVerifier
        ]));
    }
    catch {
        throw Error('Invalid agents, tasks, handoffs or deterministic criteria. Check IDs, required fields and reference labels.');
    }
    const agentIds = new Set((c.agents as {
        id: string;
    }[]).map(a => a.id));
    if (!Array.isArray(v.teams) || v.teams.length > 8) {
        throw Error('Teams must be an array of at most eight groups');
    }
    const teams = new Set<string>();
    for (const team of v.teams) {
        fields(team, [
            'id', 'name', 'agentIds'
        ]);
        if (!id(team.id)
            || teams.has(team.id as string)
            || typeof team.name !== 'string'
            || !team.name.trim()
            || team.name.length > 80
            || !Array.isArray(team.agentIds)
            || !team.agentIds.length
            || new Set(team.agentIds).size !== team.agentIds.length
            || team.agentIds.some(member => typeof member !== 'string'
                || !agentIds.has(member))) {
            throw Error('Invalid team identity or member reference');
        }
        teams.add(team.id as string);
    }
    return v as unknown as DefinitionBundle;
}
export class DefinitionLibrary {
    private revision = 0;
    private saved: DefinitionBundle[] = [];
    constructor(private history: LocalExecutionHistory, private host: {
        connections: () => readonly HostConnection[];
        current: () => HarnessConfiguration;
        configure: (c: HarnessConfiguration) => void;
    }) {
        for (const record of history.readRecords().filter(r => r.kind === 'definitions.saved').sort((a, b) => (a.payload as {
            revision: number;
        }).revision - (b.payload as {
            revision: number;
        }).revision)) {
            const p = record.payload as {
                revision: number;
                bundle: DefinitionBundle;
            };
            if (record.redacted || p.revision !== this.revision + 1) {
                throw Error('Definition history requires reconciliation');
            }
            const bundle = this.check(JSON.stringify(p.bundle));
            if (this.saved.length >= 32) {
                throw Error('Definition history exceeds library limit');
            }
            if (this.saved.some(x => x.id === bundle.id && x.version === bundle.version)) {
                throw Error('Conflicting definition history');
            }
            this.saved.push(bundle);
            this.revision++;
        }
    }
    private check(text: string) {
        const bundle = validateDefinition(text);
        const cleaned = this.history.sanitize(bundle);
        const strings: string[] = [];
        const collect = (v: unknown): void => {
            if (typeof v === 'string') {
                strings.push(v);
            }
            else if (v && typeof v === 'object') {
                Object.values(v).forEach(collect);
            }
        };
        collect(bundle);
        const secrets = Object.entries(process.env).filter(([key, value]) => /(?:TOKEN|SECRET|PASSWORD|CREDENTIAL|API[_-]?KEY|PRIVATE[_-]?KEY|ACCESS[_-]?KEY|AUTH|COOKIE|SESSION)/i.test(key)
            && value
            && value.length >= 4).map(([, value]) => value!);
        if (cleaned.redacted
            || secrets.some(secret => strings.some(value => value.includes(secret)))) {
            throw Error('Remove credentials or sensitive values before importing');
        }
        return bundle;
    }
    list(): DefinitionList {
        return {
            revision: this.revision, items: this.saved.map(b => ({
                id: b.id, name: b.name, version: b.version, agents: b.configuration.agents.length, teams: b.teams.length, workflows: b.configuration.workflows.length, agentSummaries: b.configuration.agents.map(({ instructions: _i, capabilities: _c, ...a }) => a), teamSummaries: structuredClone(b.teams)
            }))
        };
    }
    export(id: string, version: string) {
        const b = this.saved.find(x => x.id === id
            && x.version === version);
        if (!b) {
            throw Error('Unknown saved definition');
        }
        const clean = this.check(JSON.stringify(b));
        return structuredClone(clean);
    }
    private configuration(b: DefinitionBundle): HarnessConfiguration {
        if (b.configuration.workflows.length) {
            return b.configuration;
        }
        const c = this.host.current();
        const agents = new Map(c.agents.map(a => [
            a.id, a
        ]));
        for (const a of b.configuration.agents)
            agents.set(a.id, a);
        return {
            agents: [
                ...agents.values()
            ], workflows: c.workflows
        };
    }
    preview(text: string, mode: 'store' | 'activate' = 'store'): DefinitionPreview {
        if (mode !== 'store' && mode !== 'activate') {
            throw Error('Unsupported preview mode');
        }
        const b = this.check(text);
        if (mode === 'store'
            && (this.saved.length >= 32
                || this.saved.some(x => x.id === b.id
                    && x.version === b.version))) {
            throw Error('Version already exists or library is full; choose a new version');
        }
        const config = mode === 'activate' ? this.configuration(b) : b.configuration;
        const compatibility = b.configuration.agents.map(a => {
            const h = this.host.connections().find(x => x.id === a.connectionId);
            const base = {
                agentId: a.id, mode: h?.mode ?? 'unknown' as const
            };
            if (!h) {
                return this.host.connections().some(x => x.provider === a.provider) ? {
                    ...base, status: 'unconfigured' as const, reason: 'Provider adapter exists, but this connection is not configured.'
                } : {
                    ...base, status: 'incompatible' as const, reason: 'No installed adapter advertises this provider.'
                };
            }
            if (h.provider !== a.provider
                || a.capabilities.some(c => !h.capabilities.includes(c))
                || h.models
                    && !h.models.includes(a.model)) {
                return {
                    ...base, status: 'incompatible' as const, reason: 'Provider, model or capabilities do not match the installed connection.'
                };
            }
            if (h.readiness === 'unsupported') {
                return {
                    ...base, status: 'incompatible' as const, reason: 'This runtime integration cannot enforce proposal-only permissions.'
                };
            }
            if (h.readiness === 'credentials_missing') {
                return {
                    ...base, status: 'unconfigured' as const, reason: 'API credential is missing from the host environment. Configure it and restart THALA.'
                };
            }
            if (!h.enabled || h.mode === 'live' && h.authorizedForLiveRequests !== true) {
                return {
                    ...base, status: 'unconfigured' as const, reason: 'Connection is disabled or missing host permission.'
                };
            }
            if (!h.models) {
                return {
                    ...base, status: 'unconfigured' as const, reason: 'Host has not advertised supported models.'
                };
            }
            return {
                ...base, status: 'supported' as const, reason: h.mode === 'live' ? 'Installed text connection. Live execution still needs its separate scoped approval.' : 'Installed offline simulation connection.'
            };
        });
        if (mode === 'activate' && compatibility.every(x => x.status === 'supported')) {
            try {
                validateConfiguration(config, this.host.connections(), new VerificationEngine([
                    textEqualsVerifier, numericVerifier, numericCollectionVerifier, normalizedTextVerifier, jsonSchemaVerifier
                ]));
            }
            catch {
                throw Error('Combined active configuration exceeds limits or has invalid task references');
            }
        }
        const body = {
            bundle: b, mode, revision: this.revision, current: hash(this.host.current()), compatibility
        };
        return {
            bundle: b, mode, revision: this.revision, compatibility, replacesConfiguration: !!b.configuration.workflows.length, stored: this.saved.some(x => hash(x) === hash(b)), digest: hash(body)
        };
    }
    save(text: string, digest: string) {
        const p = this.preview(text);
        if (p.digest !== digest) {
            throw Error('Preview is stale or content changed');
        }
        if (this.saved.length >= 32
            || this.saved.some(x => x.id === p.bundle.id
                && x.version === p.bundle.version)) {
            throw Error('Version already exists or library is full; choose a new version');
        }
        const operation = `definitions/revision/${this.revision + 1}`;
        this.history.reserve({
            runId: randomUUID(), taskExecutionId: randomUUID(), attemptId: randomUUID(), logicalOperationId: operation
        }, {
            logicalOperationId: operation, repeatability: 'non-repeatable'
        }, hash(p.bundle));
        this.history.record('definitions.saved', {
            runId: randomUUID()
        }, {
            revision: this.revision + 1, bundle: p.bundle
        });
        this.saved.push(p.bundle);
        this.revision++;
        return this.list();
    }
    activate(text: string, digest: string, reviewed: boolean) {
        const p = this.preview(text, 'activate');
        if (p.digest !== digest
            || reviewed !== true
            || p.compatibility.some(x => x.status !== 'supported')
            || !this.saved.some(x => hash(x) === hash(p.bundle))) {
            throw Error('Saved version, current preview, compatible host connections and human criteria review required');
        }
        this.history.record('definitions.reviewed', {
            runId: randomUUID()
        }, {
            id: p.bundle.id, version: p.bundle.version, digest, grantsLiveExecution: false
        });
        this.host.configure(this.configuration(p.bundle));
        this.history.record('definitions.activated', {
            runId: randomUUID()
        }, {
            id: p.bundle.id, version: p.bundle.version, digest, grantsLiveExecution: false
        });
    }
}

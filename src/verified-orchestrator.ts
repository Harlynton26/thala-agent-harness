import { createHash, randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { AgentRegistry } from './registry.js';
import { SequentialOrchestrator, ExecutionStorageError } from './orchestrator.js';
import { assertExecutionActive, validateOptions, validateTimeout } from './execution-control.js';
import { VerificationEngine } from './verification.js';
import { LocalExecutionHistory, checkedOperation } from './history.js';
import { checkedAgentResult } from './agent-result.js';
import { deterministicDecision, numericCollectionVerifier } from './deterministic.js';
import { FileEvidenceReader, plain } from './file-evidence.js';
import type { FileEvidenceSource, FileObservation } from './file-evidence.js';
import type { LogicalOperation } from './history.js';
import type {
    AcceptanceCriterion,
    AgentResponse,
    ExecutionContext,
    ExecutionLogger,
    ExecutionResult,
    RunOptions,
    TaskPolicy,
    TaskSpec,
    VerificationObserver,
} from './types.js';
export type { FileEvidenceSource } from './file-evidence.js';
export type VerifiedOutcome = 'verified' | 'rejected' | 'failed' | 'cancelled' | 'timed_out' | 'review_required';
export interface VerifiedTaskPolicy extends Omit<TaskPolicy, 'operation' | 'requireDeterministic'> {
    readonly agentId: string;
    readonly operation: LogicalOperation;
}
export interface VerifiedConfiguration {
    readonly historyDirectory: string;
    readonly tasks: readonly VerifiedTaskPolicy[];
    readonly sources: readonly FileEvidenceSource[];
}
export interface BoundFileEvidence {
    readonly sourceId: string;
    readonly taskId: string;
    readonly runId: string;
    readonly taskExecutionId: string;
    readonly attemptId: string;
    readonly candidateSha256: string;
    readonly policySha256: string;
    readonly observedSha256: string;
    readonly sourceVersion: string;
    readonly beforeVersion: string;
    readonly sampledAtMs: number;
    readonly validity: 'task' | 'run';
}
export interface VerifiedExecutionResult {
    readonly status: VerifiedOutcome;
    readonly reason: string;
    readonly policySha256: string;
    readonly runId: string;
    readonly execution?: ExecutionResult;
    readonly evidence: readonly BoundFileEvidence[];
}
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const verifierIds = [
    'text.equals', 'number.close', 'number.collection', 'text.normalized', 'json.schema'
];
function freeze<T>(value: T): T {
    if (value && typeof value === 'object') {
        for (const item of Object.values(value))
            freeze(item);
        Object.freeze(value);
    }
    return value;
}
function checks(observers: VerificationObserver[]) {
    return new VerificationEngine(verifierIds.map(id => id === 'number.collection' ? numericCollectionVerifier : ({
        id, async verify({ criterion, output }: {
            criterion: AcceptanceCriterion;
            output: string;
        }) {
            const passed = deterministicDecision(criterion, output);
            if (passed === undefined) {
                throw new Error('Unsupported independent decision');
            }
            return {
                passed, reason: passed ? 'Host-established deterministic contract passed' : 'Host-established deterministic contract rejected the observation', evidence: [
                    {
                        description: 'Independent engine comparison', expected: criterion.expected, actual: output
                    }
                ]
            };
        }
    })), observers);
}
/** Explicit supported profile. Legacy low-level execution is not silently relabelled as verified. */
export class VerifiedOrchestrator {
    private readonly tasks: readonly VerifiedTaskPolicy[];
    private readonly readers: ReadonlyMap<string, FileEvidenceReader>;
    private readonly historyDirectory: string;
    readonly policySha256: string;
    constructor(private readonly registry: AgentRegistry, private readonly logger: ExecutionLogger, configuration: VerifiedConfiguration) {
        plain(configuration, [
            'historyDirectory', 'tasks', 'sources'
        ]);
        if (typeof configuration.historyDirectory !== 'string'
            || !isAbsolute(configuration.historyDirectory)
            || !Array.isArray(configuration.tasks)
            || !configuration.tasks.length
            || configuration.tasks.length > 8
            || !Array.isArray(configuration.sources)
            || configuration.sources.length > 8) {
            throw new Error('Explicit bounded host tasks, sources and durable history required');
        }
        const readers = new Map<string, FileEvidenceReader>();
        for (const source of configuration.sources) {
            const reader = new FileEvidenceReader(source);
            if (readers.has(source.id)) {
                throw new Error('Duplicate evidence source');
            }
            readers.set(source.id, reader);
        }
        const verifier = checks([
            ...readers.keys()
        ].map(id => ({
            id, description: 'Host file observation', observe: async () => undefined
        })));
        const ids = new Set<string>(), references = new Map<string, string>();
        const establish = (criteria: readonly AcceptanceCriterion[], external: boolean) => {
            const prepared = verifier.prepare(criteria);
            if (prepared.length > 8
                || prepared.some(c => !c.referenceId
                    || c.expected.length > 8192
                    || !verifierIds.includes(c.verifierId)
                    || !external
                        && c.observationId)) {
                throw new Error('Established supported deterministic requirements required');
            }
            for (const c of prepared) {
                const contract = JSON.stringify([
                    c.verifierId, c.expected, c.policy ?? null
                ]);
                if (references.has(c.referenceId!) && references.get(c.referenceId!) !== contract) {
                    throw new Error('Conflicting shared host reference');
                }
                references.set(c.referenceId!, contract);
            }
            return prepared;
        };
        this.tasks = freeze(configuration.tasks.map(item => {
            plain(item, [
                'taskId', 'agentId', 'acceptanceCriteria', 'handoff', 'operation'
            ]);
            if (typeof item.taskId !== 'string'
                || !item.taskId.trim()
                || ids.has(item.taskId)
                || typeof item.agentId !== 'string') {
                throw new Error('Unique assigned host tasks required');
            }
            registry.get(item.agentId);
            const operation = checkedOperation(item.operation), acceptanceCriteria = establish(item.acceptanceCriteria, true);
            if (acceptanceCriteria.some(c => c.observationId
                && acceptanceCriteria.filter(other => other.observationId === c.observationId).length !== 1)) {
                throw new Error('An observation source must have one objective per task');
            }
            if (operation.repeatability === 'non-repeatable'
                && !acceptanceCriteria.some(c => c.observationId
                    && readers.get(c.observationId)?.source.freshness === 'changed-after-dispatch')) {
                throw new Error('Non-repeatable operations require independently observed changed evidence');
            }
            let handoff: TaskPolicy['handoff'];
            if (item.handoff !== undefined) {
                plain(item.handoff, [
                    'fromTaskId', 'acceptanceCriteria'
                ]);
                if (!ids.has(item.handoff.fromTaskId)) {
                    throw new Error('Required host handoff must name an earlier task');
                }
                handoff = {
                    fromTaskId: item.handoff.fromTaskId, acceptanceCriteria: establish(item.handoff.acceptanceCriteria, false)
                };
            }
            ids.add(item.taskId);
            return {
                taskId: item.taskId, agentId: item.agentId, operation, acceptanceCriteria, ...(handoff ? {
                    handoff
                } : {})
            };
        }));
        this.readers = readers;
        this.historyDirectory = configuration.historyDirectory;
        this.policySha256 = hash(JSON.stringify({
            tasks: this.tasks, sources: [
                ...readers.values()
            ].map(r => r.source)
        }));
    }
    async run(plan: readonly TaskSpec[], options: RunOptions = {}): Promise<VerifiedExecutionResult> {
        plain(options, [
            'signal', 'timeoutMs', 'taskTimeoutMs'
        ]);
        validateOptions(options);
        validateTimeout(options.taskTimeoutMs, 'Task timeout');
        options = Object.freeze({
            ...options, timeoutMs: options.timeoutMs ?? 30000, taskTimeoutMs: options.taskTimeoutMs ?? 10000
        });
        const began = performance.now();
        let runId: string = randomUUID(), execution: ExecutionResult | undefined, history: LocalExecutionHistory | undefined;
        let issue: string | undefined, dispatched = false, started = false;
        const evidence: BoundFileEvidence[] = [], baseline = new Map<string, FileObservation>(), contexts = new Map<string, {
            context: ExecutionContext;
            candidate: string;
        }>();
        const result = (status: VerifiedOutcome, reason: string): VerifiedExecutionResult => freeze({
            status, reason, policySha256: this.policySha256, runId, ...(execution ? {
                execution
            } : {}), evidence: [
                ...evidence
            ]
        });
        const stopped = () => options.signal?.aborted ? 'cancelled' as const : options.timeoutMs !== undefined
            && performance.now() - began >= options.timeoutMs ? 'timed_out' as const : undefined;
        const validate = (receipts: readonly BoundFileEvidence[]) => {
            for (const receipt of receipts) {
                const reader = this.readers.get(receipt.sourceId)!;
                if (performance.now() - receipt.sampledAtMs > reader.source.maxAgeMs
                    || reader.capture().version !== receipt.sourceVersion) {
                    issue = 'Evidence became stale or changed after observation';
                    throw new Error(issue);
                }
            }
        };
        try {
            if (!Array.isArray(plan) || plan.length !== this.tasks.length) {
                return result('rejected', 'Plan omits or adds mandatory host tasks');
            }
            for (let i = 0; i < plan.length; i++) {
                const t = plan[i]!;
                plain(t, [
                    'id', 'agentId', 'instruction', 'input', 'acceptanceCriteria', 'timeoutMs', 'handoffFrom', 'handoffContract'
                ]);
                if (t.id !== this.tasks[i]!.taskId || t.agentId !== this.tasks[i]!.agentId) {
                    return result('rejected', 'Plan differs from the complete assigned host sequence');
                }
            }
            history = new LocalExecutionHistory(this.historyDirectory);
            if (history.sanitize({
                plan, requirements: this.tasks
            }).redacted) {
                return result('review_required', 'Sensitive configuration or candidate context requires host review');
            }
            const observers: VerificationObserver[] = [
                ...this.readers
            ].map(([id, reader]) => ({
                id, description: 'Bounded independent host file observation', observe: async (identity) => {
                    const captured = contexts.get(identity.taskId ?? '');
                    const prior = baseline.get(`${identity.taskId}/${id}`);
                    if (!captured
                        || !prior
                        || identity.runId !== captured.context.runId
                        || !captured.context.attemptId
                        || !captured.context.taskExecutionId) {
                        issue = 'Observation lacks exact execution identity';
                        return undefined;
                    }
                    try {
                        const observation = reader.capture();
                        if (observation.value === undefined
                            || history!.sanitize(observation.value).redacted) {
                            return undefined;
                        }
                        const criterion = this.tasks.find(t => t.taskId === identity.taskId)!.acceptanceCriteria.find(c => c.observationId === id)!;
                        if (reader.source.freshness === 'changed-after-dispatch'
                            && prior.version === observation.version
                            && deterministicDecision(criterion, observation.value) === true) {
                            issue = 'Prior evidence cannot establish this attempt performed the operation';
                            return undefined;
                        }
                        const receipt = freeze({
                            sourceId: id, taskId: identity.taskId!, runId: identity.runId!, taskExecutionId: captured.context.taskExecutionId, attemptId: captured.context.attemptId, candidateSha256: hash(captured.candidate), policySha256: this.policySha256, observedSha256: hash(observation.value), sourceVersion: observation.version, beforeVersion: prior.version, sampledAtMs: observation.sampledAt, validity: reader.source.validity
                        });
                        history!.record('verified.observation', {
                            runId, taskExecutionId: receipt.taskExecutionId, attemptId: receipt.attemptId
                        }, receipt);
                        evidence.push(receipt);
                        return observation.value;
                    }
                    catch {
                        issue = 'Independent host evidence unavailable or storage failed';
                        return undefined;
                    }
                }
            }));
            const verifier = checks(observers), registry = new AgentRegistry();
            for (const id of new Set(this.tasks.map(t => t.agentId))) {
                const agent = this.registry.get(id);
                registry.register({
                    config: agent.config, execute: async (task, handoff, context) => {
                        for (const c of this.tasks.find(t => t.taskId === task.id)!.acceptanceCriteria)
                            if (c.observationId) {
                                try {
                                    baseline.set(`${task.id}/${c.observationId}`, this.readers.get(c.observationId)!.capture());
                                }
                                catch {
                                    issue = 'Evidence source changed before agent invocation';
                                    throw new Error(issue);
                                }
                            }
                        assertExecutionActive(context.signal);
                        dispatched = true;
                        const response = await agent.execute(task, handoff, context), normalized = checkedAgentResult(response);
                        assertExecutionActive(context.signal);
                        if (Buffer.byteLength(normalized.text) > 65536
                            || history!.sanitize(normalized.text).redacted) {
                            issue = 'Candidate exceeds supported bounds or contains sensitive material';
                            throw new Error(issue);
                        }
                        contexts.set(task.id, {
                            context, candidate: normalized.text
                        });
                        return normalized.execution
                            || normalized.usage ? normalized as AgentResponse : normalized.text;
                    }
                });
            }
            const host = {
                requireTaskPolicies: true, tasks: this.tasks.map(({ agentId: _agent, ...task }) => ({
                    ...task, requireDeterministic: true
                }))
            };
            const engine = new SequentialOrchestrator(registry, {
                log: event => {
                    runId = event.runId;
                    started = true;
                    if (event.type === 'run.started') {
                        history!.record('verified.required', {
                            runId
                        }, {
                            policySha256: this.policySha256
                        });
                    }
                    if (event.type === 'task.verified') {
                        validate(evidence.filter(r => r.validity === 'run'
                            || r.taskId === event.taskId));
                    }
                    this.logger.log(event);
                }
            }, verifier, host, {
                history, operations: Object.fromEntries(this.tasks.map(t => [
                    t.taskId, t.operation
                ]))
            }, {
                beforeTask: async (task) => {
                    validate(evidence.filter(r => r.validity === 'run'));
                    for (const c of this.tasks.find(t => t.taskId === task.id)!.acceptanceCriteria)
                        if (c.observationId) {
                            try {
                                baseline.set(`${task.id}/${c.observationId}`, this.readers.get(c.observationId)!.capture());
                            }
                            catch {
                                issue = 'Evidence source is inaccessible before dispatch';
                                throw new Error(issue);
                            }
                        }
                }
            });
            execution = await engine.run(plan, options);
            let status: VerifiedOutcome = execution.status === 'succeeded' ? 'verified' : execution.status === 'cancelled'
                || execution.status === 'timed_out' ? execution.status : 'failed';
            const failure = execution.results.find(r => r.status !== 'succeeded'
                && r.status !== 'skipped');
            if (failure?.status === 'failed') {
                if (failure.operationBlocked) {
                    status = failure.operationBlocked === 'duplicate_operation' ? 'rejected' : 'review_required';
                }
                else if (issue
                    || 'verification' in failure
                        && failure.verification.status === 'review_required') {
                    status = 'review_required';
                }
                else if (failure.failureKind === 'verification'
                    || failure.failureKind === 'handoff') {
                    status = 'rejected';
                }
            }
            if (status === 'verified') {
                validate(evidence.filter(r => r.validity === 'run'));
            }
            status = status === 'verified' ? stopped() ?? status : status;
            const reason = status === 'verified' ? 'All mandatory host contracts and exact-run evidence established' : issue ?? `Execution settled as ${status}; no verified completion`;
            if (status !== 'verified') {
                history.record('run.acceptance_revoked', {
                    runId
                }, {
                    status, reason
                });
            }
            history.record('verified.outcome', {
                runId
            }, {
                status, reason, policySha256: this.policySha256, evidence
            });
            if (status === 'verified' && stopped()) {
                status = stopped()!;
                history.record('run.acceptance_revoked', {
                    runId
                }, {
                    status, reason: 'Deadline or cancellation during final evidence flush'
                });
                return result(status, 'Final evidence flush was interrupted');
            }
            return result(status, reason);
        }
        catch (error) {
            const interruption = stopped();
            const status = interruption ?? (issue
                || dispatched ? 'review_required' : history
                && !started
                && !(error instanceof ExecutionStorageError) ? 'rejected' : 'failed');
            try {
                history?.record('run.acceptance_revoked', {
                    runId
                }, {
                    status, reason: issue ?? 'Required verification or history unavailable'
                });
            }
            catch { /* No completion can escape a failed required audit write. */ }
            return result(status, issue ?? 'Required configuration, execution or durable audit unavailable; completion is not established');
        }
    }
}

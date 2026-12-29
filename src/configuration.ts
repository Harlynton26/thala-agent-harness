import { AgentRegistry } from './registry.js';
import { AdapterAgent } from './adapter-agent.js';
import type {
    Agent,
    ExecutionContext,
    ModelAdapter,
    OrchestrationPolicy,
    TaskSpec,
} from './types.js';
import { VerificationEngine, textEqualsVerifier } from './verification.js';
import {
    numericVerifier,
    numericCollectionVerifier,
    normalizedTextVerifier,
    jsonSchemaVerifier,
} from './deterministic.js';
export const connectionCapabilities = [
    'text-output', 'handoff-input', 'cooperative-cancellation'
] as const;
export type ConnectionCapability = typeof connectionCapabilities[number];
export interface AgentDefinition {
    readonly id: string;
    readonly name: string;
    readonly role: string;
    readonly instructions: string;
    readonly provider: string;
    readonly connectionId: string;
    readonly model: string;
    readonly capabilities: readonly ConnectionCapability[];
}
export interface ConfiguredTask extends TaskSpec {
    readonly pauseBefore?: boolean;
}
export interface WorkflowDefinition {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly tasks: readonly ConfiguredTask[];
}
export interface HarnessConfiguration {
    readonly agents: readonly AgentDefinition[];
    readonly workflows: readonly WorkflowDefinition[];
}
export interface HostConnection {
    readonly id: string;
    readonly provider: string;
    readonly mode: 'offline' | 'live';
    readonly models?: readonly string[];
    readonly readiness?: 'configured' | 'credentials_missing' | 'unconfigured' | 'unsupported';
    readonly enabled: boolean;
    readonly permissions: 'read-only';
    readonly authorizedForLiveRequests?: boolean;
    readonly capabilities: readonly ConnectionCapability[];
    createAdapter(definition: AgentDefinition): ModelAdapter;
}
export interface AgentExchange {
    readonly direction: 'request' | 'response';
    readonly taskId: string;
    readonly agentId: string;
    readonly text: string;
    readonly handoff?: string;
}
const id = (value: unknown): value is string => typeof value === 'string'
    && /^[a-z][a-z0-9-]{0,47}$/.test(value);
function shape(value: unknown, keys: readonly string[]): asserts value is Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value) || ![
        Object.prototype, null
    ].includes(Object.getPrototypeOf(value))
        || Object.values(Object.getOwnPropertyDescriptors(value)).some(item => !('value' in item))
        || Object.keys(value).some(key => !keys.includes(key))) {
        throw new Error('Unsupported configuration field');
    }
}
function text(value: unknown, max: number): asserts value is string {
    if (typeof value !== 'string'
        || !value.trim()
        || value.length > max) {
        throw new Error('Missing or oversized configuration text');
    }
}
function capabilities(value: unknown): asserts value is ConnectionCapability[] {
    if (!Array.isArray(value)
        || !value.length
        || new Set(value).size !== value.length
        || value.some(item => !connectionCapabilities.includes(item))) {
        throw new Error('Unsupported connection capability');
    }
}
function boundedData(value: unknown, depth = 0): void {
    if (depth > 16) {
        throw new Error('Configuration nesting exceeds limit');
    }
    if (value === null || [
        'string', 'boolean', 'undefined'
    ].includes(typeof value) || typeof value === 'number' && Number.isFinite(value)) {
        return;
    }
    if (!value || typeof value !== 'object' || ![
        Object.prototype, null, Array.prototype
    ].includes(Object.getPrototypeOf(value))) {
        throw new Error('Configuration must be plain data');
    }
    if (Object.keys(value).length > 128) {
        throw new Error('Configuration exceeds collection limit');
    }
    for (const item of Object.values(Object.getOwnPropertyDescriptors(value))) {
        if (!('value' in item)) {
            throw new Error('Configuration accessors are unsupported');
        }
        boundedData(item.value, depth + 1);
    }
}
/** No credentials, commands, permission policies, or endpoints exist in the user configuration schema. */
export function validateConfiguration(value: unknown, connections: readonly HostConnection[], verifier: VerificationEngine): HarnessConfiguration {
    boundedData(value);
    if (Buffer.byteLength(JSON.stringify(value) ?? '') > 16384) {
        throw new Error('Configuration exceeds 16 KiB');
    }
    shape(value, [
        'agents', 'workflows'
    ]);
    if (!Array.isArray(value.agents)
        || !value.agents.length
        || value.agents.length > 8
        || !Array.isArray(value.workflows)
        || !value.workflows.length
        || value.workflows.length > 8) {
        throw new Error('Configure 1–8 agents and workflows');
    }
    const bindings = new Map<string, HostConnection>();
    for (const binding of connections) {
        if (!id(binding.id)
            || bindings.has(binding.id)
            || !id(binding.provider)
            || typeof binding.enabled !== 'boolean'
            || ![
                'offline', 'live'
            ].includes(binding.mode)
            || binding.permissions !== 'read-only'
            || typeof binding.createAdapter !== 'function') {
            throw new Error('Invalid host connection');
        }
        capabilities(binding.capabilities);
        bindings.set(binding.id, binding);
    }
    const agents = new Map<string, AgentDefinition>();
    for (const agent of value.agents) {
        shape(agent, [
            'id', 'name', 'role', 'instructions', 'provider', 'connectionId', 'model', 'capabilities'
        ]);
        if (!id(agent.id) || agents.has(agent.id)) {
            throw new Error('Invalid or duplicate agent ID');
        }
        text(agent.name, 64);
        text(agent.role, 96);
        text(agent.instructions, 1024);
        text(agent.model, 64);
        capabilities(agent.capabilities);
        const binding = bindings.get(agent.connectionId as string);
        if (!binding
            || agent.provider !== binding.provider
            || !binding.enabled
            || binding.mode === 'live'
                && binding.authorizedForLiveRequests !== true) {
            throw new Error('Connection unavailable or host permission missing');
        }
        if (!agent.capabilities.includes('text-output')
            || !agent.capabilities.includes('cooperative-cancellation')
            || agent.capabilities.some(item => !binding.capabilities.includes(item))) {
            throw new Error('Requested capabilities are not host-approved');
        }
        agents.set(agent.id, agent as unknown as AgentDefinition);
    }
    const workflowIds = new Set<string>();
    for (const workflow of value.workflows) {
        shape(workflow, [
            'id', 'name', 'description', 'tasks'
        ]);
        if (!id(workflow.id) || workflowIds.has(workflow.id)) {
            throw new Error('Invalid or duplicate workflow ID');
        }
        workflowIds.add(workflow.id);
        text(workflow.name, 80);
        if (typeof workflow.description !== 'string' || workflow.description.length > 256) {
            throw new Error('Invalid workflow description');
        }
        if (!Array.isArray(workflow.tasks) || !workflow.tasks.length || workflow.tasks.length > 8) {
            throw new Error('Configure 1–8 sequential tasks');
        }
        const earlier = new Set<string>();
        for (const task of workflow.tasks) {
            shape(task, [
                'id', 'agentId', 'instruction', 'input', 'acceptanceCriteria', 'handoffFrom', 'handoffContract', 'timeoutMs', 'pauseBefore'
            ]);
            if (!id(task.id) || earlier.has(task.id) || !agents.has(task.agentId as string)) {
                throw new Error('Invalid task identity or agent reference');
            }
            text(task.instruction, 1024);
            if (typeof task.input !== 'string' || task.input.length > 1024) {
                throw new Error('Invalid task input');
            }
            if (task.pauseBefore !== undefined
                && typeof task.pauseBefore !== 'boolean'
                || task.timeoutMs !== undefined
                    && (!Number.isInteger(task.timeoutMs)
                        || (task.timeoutMs as number) < 0
                        || (task.timeoutMs as number) > 60000)) {
                throw new Error('Invalid task boundary or deadline');
            }
            const prepare = (criteria: unknown) => {
                if (!Array.isArray(criteria)
                    || !criteria.length
                    || criteria.length > 4) {
                    throw new Error('Explicit acceptance criteria required');
                }
                const prepared = verifier.prepare(criteria);
                if (prepared.some(item => !item.referenceId
                    || item.expected.length > 1024
                    || ![
                        'text.equals', 'text.normalized', 'number.close', 'number.collection', 'json.schema'
                    ].includes(item.verifierId))) {
                    throw new Error('Established deterministic acceptance criteria required');
                }
            };
            prepare(task.acceptanceCriteria);
            if (task.handoffFrom !== undefined) {
                if (!earlier.has(task.handoffFrom as string)
                    || !agents.get(task.agentId as string)!.capabilities.includes('handoff-input')) {
                    throw new Error('Invalid or unsupported handoff');
                }
                prepare(task.handoffContract);
            }
            else if (task.handoffContract !== undefined) {
                throw new Error('Handoff contract requires a source');
            }
            earlier.add(task.id);
        }
    }
    return JSON.parse(JSON.stringify(value)) as HarnessConfiguration;
}
export function workflowPlan(workflow: WorkflowDefinition): TaskSpec[] { return workflow.tasks.map(({ pauseBefore: _pause, ...task }) => task); }
export function workflowPolicy(workflow: WorkflowDefinition): OrchestrationPolicy {
    return {
        requireTaskPolicies: true, tasks: workflow.tasks.map(task => ({
            taskId: task.id, acceptanceCriteria: task.acceptanceCriteria, ...(task.handoffFrom ? {
                handoff: {
                    fromTaskId: task.handoffFrom, acceptanceCriteria: task.handoffContract!
                }
            } : {})
        }))
    };
}
export function configuredRegistry(configuration: HarnessConfiguration, connections: readonly HostConnection[], exchange?: (message: AgentExchange, context: ExecutionContext) => void): AgentRegistry {
    configuration = validateConfiguration(configuration, connections, new VerificationEngine([
        textEqualsVerifier, numericVerifier, numericCollectionVerifier, normalizedTextVerifier, jsonSchemaVerifier
    ]));
    const registry = new AgentRegistry();
    for (const definition of configuration.agents) {
        const binding = connections.find(item => item.id === definition.connectionId);
        if (!binding?.enabled
            || binding.permissions !== 'read-only'
            || binding.mode === 'live'
                && binding.authorizedForLiveRequests !== true) {
            throw new Error('Host connection authorization required');
        }
        const delegate = new AdapterAgent({
            id: definition.id, description: definition.role, model: definition.model
        }, binding.createAdapter(definition));
        const agent: Agent = {
            config: delegate.config, async execute(task, handoff, context) {
                context.signal.throwIfAborted();
                const instruction = `Agent instructions:\n${definition.instructions}\n\nTask instructions:\n${task.instruction}`;
                exchange?.({
                    direction: 'request', taskId: task.id, agentId: definition.id, text: `${instruction}\n\nInput:\n${task.input}`, ...(handoff !== undefined ? {
                        handoff
                    } : {})
                }, context);
                const response = await delegate.execute({
                    ...task, instruction
                }, handoff, context);
                context.signal.throwIfAborted();
                exchange?.({
                    direction: 'response', taskId: task.id, agentId: definition.id, text: typeof response === 'string' ? response : response.text
                }, context);
                return response;
            }
        };
        registry.register(agent);
    }
    return registry;
}

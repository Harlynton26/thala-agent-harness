import { appendFileSync } from 'node:fs';
import { AgentRegistry, LocalExecutionHistory, MemoryLogger, SequentialOrchestrator, VerificationEngine, textEqualsVerifier } from '../../src/index.js';
const [directory, mode = 'complete', persistence = 'durable'] = process.argv.slice(2);
if (!directory) throw new Error('Fixture directory required');
const registry = new AgentRegistry();
registry.register({ config: { id: 'fixture', description: 'Local file receipt only', model: 'offline' }, async execute() {
  appendFileSync(`${directory}/fixture-receipts.txt`, 'DISPATCHED\n');
  if (mode === 'hang') { process.send?.('dispatched'); await new Promise(() => { setInterval(() => {}, 1000); }); }
  return 'RECORDED';
} });
const verifier = mode === 'verify-hang' ? { ...textEqualsVerifier, async verify() { process.send?.('verifying'); return await new Promise<never>(() => { setInterval(() => {}, 1000); }); } } : textEqualsVerifier;
const history = persistence === 'durable' ? new LocalExecutionHistory(directory) : undefined;
const engine = new SequentialOrchestrator(registry, new MemoryLogger(), new VerificationEngine([verifier]), undefined, history ? { history, operations: { receipt: { logicalOperationId: 'offline/order-810/receipt', repeatability: 'non-repeatable' } } } : undefined);
try {
  const result = await engine.run([{ id: 'receipt', agentId: 'fixture', instruction: 'Write a simulated local receipt', input: '', acceptanceCriteria: [{ id: 'exact', description: 'Exact independent reference', verifierId: 'text.equals', expected: 'RECORDED', referenceId: 'fixtures/receipt-v1' }] }]);
  process.send?.({ status: result.status });
} catch (error) {
  if (!(error instanceof Error) || !/^Required (?:execution history|operation reservation) storage failed/.test(error.message)) throw error;
  process.send?.({ status: 'blocked', code: 'storage_failure' });
}
process.disconnect?.();

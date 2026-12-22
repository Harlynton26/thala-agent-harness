import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from './App.js';
import type { CenterClient } from './api.js';
import type { Snapshot } from '../server/contracts.js';
import { duration, label, taskState } from './view-model.js';

afterEach(cleanup);
function initial(): Snapshot {
  const tasks = ['survey', 'analyze', 'seal'].map((id, i) => ({ id, agentId: ['oracle', 'nautilus', 'aegis'][i]!, instruction: 'Offline fixture', input: '', acceptanceCriteria: [{ id: 'exact', description: 'Match the fixed reference.', verifierId: 'text.equals', expected: ['SIGNAL: ATLAS-07', 'PATTERN: STABLE', 'REPORT: VERIFIED'][i]! }] }));
  return { agents: [{ id: 'oracle', name: 'ORACLE', role: 'Signal cartographer', glyph: '01' }, { id: 'nautilus', name: 'NAUTILUS', role: 'Pattern analyst', glyph: '02' }, { id: 'aegis', name: 'AEGIS', role: 'Report custodian', glyph: '03' }], workflows: [{ id: 'atlas-survey', name: 'Survey', description: '', tasks }, { id: 'verification-check', name: 'Challenge', description: '', tasks }], run: null };
}
function running(): Snapshot {
  return { ...initial(), run: { workflowId: 'atlas-survey', status: 'running', startedAt: new Date().toISOString(), durationMs: 20, taskDurations: {}, events: [{ type: 'run.started', runId: 'fixture', timestamp: '2026-12-20T12:00:00.000Z' }, { type: 'task.started', taskId: 'survey', agentId: 'oracle', runId: 'fixture', timestamp: '2026-12-20T12:00:00.020Z' }] } };
}
function harness(value = initial()) {
  let receive: (snapshot: Snapshot) => void = () => {};
  const client: CenterClient = {
    connect: vi.fn(async (signal, handler) => { receive = handler; handler(value); await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true })); }),
    start: vi.fn(async () => {}), cancel: vi.fn(async () => {}),
  };
  render(<App client={client}/>);
  return { client, publish: (snapshot: Snapshot) => act(() => receive(snapshot)) };
}
describe('Command Center interface', () => {
  it('shows offline policy, real empty state, registered agents, and accessible controls', async () => {
    harness();
    await screen.findByText('Engine connected');
    expect(screen.getByText('OFFLINE SIMULATION')).toBeTruthy();
    expect(screen.getByText('0 EVENTS')).toBeTruthy();
    expect(screen.getAllByText('Registered').length).toBeGreaterThanOrEqual(3);
    expect((screen.getByRole('button', { name: /Launch workflow/ }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Cancel run' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('combobox', { name: 'Predefined workflow' })).toBeTruthy();
    expect(screen.getAllByText('Library adapter · disabled here').length).toBe(2);
    expect(screen.getByText(/No live executions are available/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Skip to operations' })).toBeTruthy();
    expect(screen.getByRole('log')).toBeTruthy();
  });
  it('submits only the chosen fixed workflow and connects cancellation to the client', async () => {
    const h = harness();
    await screen.findByText('Engine connected');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'verification-check' } });
    fireEvent.click(screen.getByRole('button', { name: /Launch workflow/ }));
    await waitFor(() => expect(h.client.start).toHaveBeenCalledWith('verification-check'));
    h.publish(running());
    expect((screen.getByRole('button', { name: /Launch workflow/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    await waitFor(() => expect(h.client.cancel).toHaveBeenCalledTimes(1));
  });
  it('renders actual events, duration, failure evidence, and treats output as plain text', async () => {
    const h = harness();
    const value = running();
    const output = '<img src=x onerror=alert(1)>';
    value.run!.status = 'failed'; value.run!.durationMs = 1234;
    value.run!.events.push({ type: 'task.verification_failed', taskId: 'survey', runId: 'fixture', timestamp: '2026-12-20T12:00:01.200Z' });
    value.run!.result = { runId: 'fixture', status: 'failed', results: [{ taskId: 'survey', agentId: 'oracle', status: 'failed', failureKind: 'verification', output, error: 'Reference mismatch', verification: { status: 'failed', criteria: [{ criterionId: 'exact', verifierId: 'text.equals', status: 'failed', reason: 'Output differs from expected text', evidence: [{ description: 'Exact text comparison', expected: 'SIGNAL: ATLAS-07', actual: output }] }] } }] };
    h.publish(value);
    expect(screen.getByText('3 EVENTS')).toBeTruthy();
    expect(screen.getByText('task.verification_failed')).toBeTruthy();
    expect(screen.getByText('1.23s')).toBeTruthy();
    expect(screen.getAllByText(output).length).toBeGreaterThan(0);
    expect(document.querySelector('img')).toBe(null);
    expect(screen.getByText('Reference mismatch')).toBeTruthy();
    expect(screen.getByText('Output differs from expected text')).toBeTruthy();
    expect(screen.getByText('Exact text comparison')).toBeTruthy();
    expect(screen.getAllByText('Verification failed').length).toBeGreaterThan(0);
  });
  it('shows cancellation stage and skipped agents from settled engine results', async () => {
    const value = running();
    value.run!.status = 'cancelled';
    value.run!.result = { runId: 'fixture', status: 'cancelled', results: [{ taskId: 'survey', agentId: 'oracle', status: 'cancelled', stage: 'verification', scope: 'run', reason: 'Run cancelled' }, { taskId: 'analyze', agentId: 'nautilus', status: 'skipped', reason: 'Previous task cancelled' }] };
    harness(value);
    expect(await screen.findByText('Run cancelled')).toBeTruthy();
    expect(screen.getByText('Stage: verification · Scope: run')).toBeTruthy();
    expect(screen.getByText('Skipped')).toBeTruthy();
    expect(screen.getByText('No verification report: task cancelled.')).toBeTruthy();
    expect(screen.queryByText(/Evidence appears when the run settles/)).toBe(null);
  });
  it('allows task selection without changing the workflow', async () => {
    harness(); await screen.findByText('Engine connected');
    fireEvent.click(screen.getByRole('button', { name: 'Inspect NAUTILUS' }));
    expect(screen.getByText('PATTERN: STABLE')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Inspect NAUTILUS' }).getAttribute('aria-pressed')).toBe('true');
  });
  it('shows human-review uncertainty without presenting a verified criterion', async () => {
    const value = running(); value.run!.status = 'failed';
    value.run!.result = { runId: 'fixture', status: 'failed', results: [{ taskId: 'survey', agentId: 'oracle', status: 'failed', failureKind: 'verification', output: 'Candidate', error: 'Independent evidence unavailable; human review needed', verification: { status: 'review_required', criteria: [{ criterionId: 'exact', verifierId: 'text.equals', status: 'review_required', reason: 'Independent evidence unavailable; human review needed', evidence: [] }] } }] };
    harness(value);
    expect(await screen.findByText('Human review required')).toBeTruthy();
    expect(screen.queryByText('✓ Criterion passed')).toBe(null);
  });
  it('announces operation failures without pretending execution succeeded', async () => {
    const h = harness(); await screen.findByText('Engine connected');
    vi.mocked(h.client.start).mockRejectedValueOnce(new Error('The local server rejected this operation.'));
    fireEvent.click(screen.getByRole('button', { name: /Launch workflow/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('rejected');
    expect(screen.getByText('0 EVENTS')).toBeTruthy();
  });
  it('disables execution on a disconnected stream and offers explicit reconnection', async () => {
    const client: CenterClient = { connect: vi.fn(async () => { throw new Error('Local session unavailable.'); }), start: vi.fn(), cancel: vi.fn() };
    render(<App client={client}/>);
    expect((await screen.findByRole('alert')).textContent).toContain('Local session unavailable');
    expect((screen.getByRole('button', { name: /Launch workflow/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }));
    await waitFor(() => expect(client.connect).toHaveBeenCalledTimes(2));
  });
  it('aborts the stream when the application unmounts', async () => {
    const h = harness(); await screen.findByText('Engine connected');
    const signal = vi.mocked(h.client.connect).mock.calls[0]![0];
    cleanup(); expect(signal.aborted).toBe(true);
  });
});
describe('event-derived view model', () => {
  it('uses missing duration as a dash and never fabricates execution status', () => {
    expect(duration(undefined)).toBe('—'); expect(duration(0)).toBe('0.00s'); expect(duration(1250)).toBe('1.25s');
    expect(taskState(initial(), 'survey')).toBe('registered');
    expect(taskState(running(), 'survey')).toBe('running');
    expect(label('timed_out')).toBe('Timed out');
  });
  it('distinguishes deadlines, verification failure, execution failure, and skipped work', () => {
    for (const [event, expected] of [['task.timed_out', 'timed_out'], ['task.failed', 'execution-failed'], ['task.verification_failed', 'verification-failed'], ['task.skipped', 'skipped']] as const) {
      const value = running(); value.run!.events.push({ type: event, taskId: 'survey', runId: 'fixture', timestamp: '' });
      expect(taskState(value, 'survey')).toBe(expected);
    }
  });
});

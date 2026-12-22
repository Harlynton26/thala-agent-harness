import { useEffect, useState } from 'react';
import type { Snapshot, WorkflowId } from '../server/contracts.js';
import { createClient, type CenterClient } from './api.js';
import { duration, label, taskState } from './view-model.js';

function Sigil({ small = false }: { small?: boolean }) {
  return <svg className={small ? 'sigil small' : 'sigil'} viewBox="0 0 80 80" fill="none" aria-hidden="true"><path d="M40 4 72 23v34L40 76 8 57V23Z"/><path d="m40 15 22 13v24L40 65 18 52V28Z"/><path d="M40 20v40M26 31v13l14 9 14-9V31M20 25l6 6 7-4M60 25l-6 6-7-4M35 25l5-5 5 5"/></svg>;
}
function Celestial() {
  return <svg className="celestial" viewBox="0 0 440 300" fill="none" aria-hidden="true"><circle cx="220" cy="150" r="112"/><circle cx="220" cy="150" r="87"/><ellipse cx="220" cy="150" rx="155" ry="43" transform="rotate(-25 220 150)"/><path d="m220 27 105 184H115ZM220 273 115 89h210ZM65 150h310M220 8v284"/><circle cx="220" cy="150" r="31"/><path d="m220 117 28 49h-56Z"/><circle cx="327" cy="97" r="4"/><circle cx="106" cy="202" r="3"/></svg>;
}
const defaultClient = createClient();
export function App({ client = defaultClient }: { client?: CenterClient }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [connection, setConnection] = useState(0);
  const [workflowId, setWorkflow] = useState<WorkflowId>('atlas-survey');
  const [selectedTask, setSelectedTask] = useState('survey');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const control = new AbortController();
    setConnected(false);
    void client.connect(control.signal, value => { if (!control.signal.aborted) { setSnapshot(value); setConnected(true); } })
      .catch(reason => { if (!control.signal.aborted) { setConnected(false); setError(reason instanceof Error ? reason.message : 'Local connection failed.'); } });
    return () => control.abort();
  }, [client, connection]);
  const run = snapshot?.run;
  const running = run?.status === 'running';
  const activeTask = run?.events.filter(event => event.type === 'task.started').at(-1)?.taskId;
  useEffect(() => { if (activeTask) setSelectedTask(activeTask); }, [activeTask, run?.startedAt]);
  useEffect(() => {
    if (!running || !connected) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running, connected]);
  const workflow = snapshot?.workflows.find(item => item.id === (run?.workflowId ?? workflowId));
  const task = workflow?.tasks.find(item => item.id === selectedTask) ?? workflow?.tasks[0];
  const result = run?.result?.results.find(item => item.taskId === task?.id);
  const verification = result && 'verification' in result ? result.verification : undefined;
  const elapsed = run ? running && connected ? Math.max(run.durationMs, now - Date.parse(run.startedAt)) : run.durationMs : undefined;
  const verified = run?.events.filter(event => event.type === 'task.verified').length ?? 0;
  const handoffs = run?.events.filter(event => event.type === 'task.handoff').length ?? 0;
  async function action(operation: () => Promise<void>) {
    setBusy(true); setError('');
    try { await operation(); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Operation failed.'); }
    finally { setBusy(false); }
  }
  return <div className="app-shell">
    <a className="skip-link" href="#main">Skip to operations</a>
    <aside className="sidebar" aria-label="Command Center navigation">
      <a href="#main" className="brand"><Sigil/><span>THALA<small>COMMAND CENTER</small></span></a>
      <div className="sidebar-label">OPERATIONS / 01</div>
      <nav><a className="nav-current" href="#main"><span>◈</span> Mission control</a><a href="#registry"><span>◇</span> Agent registry</a><a href="#verification"><span>⌾</span> Verification</a><a href="#events"><span>≋</span> Event stream</a></nav>
      <div className="sidebar-bottom"><Sigil small/><p>Trust is earned<br/>through evidence.</p><span className="tiny">THALA · PHASE 3A</span></div>
    </aside>
    <div className="workspace">
      <header className="topbar"><span className="breadcrumb">THALA <span>/</span> LOCAL OPERATIONS</span><div className="connection"><span className={connected ? 'dot online' : 'dot'}/>{connected ? 'Engine connected' : 'Engine disconnected'}<span className="local-tag">LOOPBACK ONLY</span></div></header>
      <main id="main" tabIndex={-1}>
        <section className="hero" aria-labelledby="hero-title"><div><p className="eyebrow">THE ATLANTEAN PROTOCOL <span>✦</span></p><h1 id="hero-title">Intelligence,<br/><em>with proof.</em></h1><p className="hero-copy">A clear view of every agent, handoff, and verified outcome.</p></div><Celestial/><div className="hero-mark"><span>◈</span><p>INDEPENDENT ENGINE<br/><strong>Evidence before completion</strong></p></div></section>
        {error && <div className="error-banner" role="alert">{error}{!connected && <button onClick={() => { setError(''); setConnection(value => value + 1); }}>Reconnect</button>}</div>}
        <div className="content-grid"><div className="primary-column">
          <section className="panel mission" aria-labelledby="mission-title"><div className="panel-heading"><div><p className="eyebrow">MISSION PARAMETERS</p><h2 id="mission-title">ATLAS signal protocol</h2></div><span className="badge simulation">OFFLINE SIMULATION</span></div><p className="muted">Deterministic mock agents. Real orchestration. Independent verification.</p><div className="mission-controls"><div className="select-field"><label htmlFor="workflow">Predefined workflow</label><select id="workflow" value={workflowId} disabled={running || busy} onChange={event => setWorkflow(event.target.value as WorkflowId)}><option value="atlas-survey">Signal survey · expected success</option><option value="verification-check">Verification challenge · expected failure</option></select></div><button className="launch" disabled={!connected || running || busy} onClick={() => void action(() => client.start(workflowId))}><span aria-hidden="true">▷</span> Launch workflow</button><button className="cancel" disabled={!connected || !running || busy} onClick={() => void action(() => client.cancel())}>Cancel run</button></div><div className="mission-foot"><span>NO PROVIDER REQUESTS</span><span>20s run budget · 6s per task</span></div></section>
          <section id="registry" className="panel agents-panel" aria-labelledby="agents-title"><div className="panel-heading"><div><p className="eyebrow">SEQUENTIAL EXECUTION</p><h2 id="agents-title">Agent constellation</h2></div><span className={`badge ${run?.status ?? ''}`} role="status">{run ? label(run.status) : 'Awaiting launch'}</span></div><p className="muted flow-description">Candidates advance only after their acceptance criteria pass.</p><div className="agent-flow">{snapshot?.agents.map((agent, index) => {
            const agentTask = workflow?.tasks.find(item => item.agentId === agent.id);
            const state = agentTask ? taskState(snapshot, agentTask.id) : 'registered';
            return <div className="agent-slot" key={agent.id}><button className={`agent-card ${state} ${selectedTask === agentTask?.id ? 'selected' : ''}`} aria-pressed={selectedTask === agentTask?.id} aria-label={`Inspect ${agent.name}`} onClick={() => setSelectedTask(agentTask?.id ?? 'survey')}><span className="node-top"><span className="node-number">{agent.glyph} / MOCK</span><span className="node-dot"/></span><span className="agent-symbol" aria-hidden="true">{index === 0 ? '◇' : index === 1 ? '⌾' : '⟁'}</span><strong>{agent.name}</strong><span className="agent-role">{agent.role}</span><span className="agent-state">{label(state)}</span><span className="agent-duration">{duration(agentTask ? run?.taskDurations[agentTask.id] : undefined)}</span></button>{index < 2 && <span className={`handoff ${run?.events.some(event => event.type === 'task.handoff' && event.sourceTaskId === agentTask?.id) ? 'transferred' : ''}`} aria-label={`Handoff ${index + 1}: ${run?.events.some(event => event.type === 'task.handoff' && event.sourceTaskId === agentTask?.id) ? 'transferred' : 'pending'}`}>→</span>}</div>;
          }) ?? <p className="muted">Connecting to the local registry…</p>}</div><div className="metrics"><div><span>VERIFIED TASKS</span><strong>{verified}<small> / {workflow?.tasks.length ?? '—'}</small></strong></div><div><span>CONFIRMED HANDOFFS</span><strong>{handoffs}</strong></div><div><span>RUN DURATION</span><strong>{duration(elapsed)}</strong></div></div><p className="pacing-note">Mock pacing makes transitions visible; durations include execution and verification.</p></section>
          <section id="events" className="panel event-panel" aria-labelledby="events-title"><div className="panel-heading"><div><p className="eyebrow">ENGINE TELEMETRY</p><h2 id="events-title">Execution stream</h2></div><span className="event-count">{run?.events.length ?? 0} EVENTS</span></div><div className="event-list" role="log" aria-live="off" aria-label="Real engine execution events" tabIndex={0}>{run?.events.length ? [...run.events].reverse().map((event, index) => <div className={`event-row ${event.type.includes('failed') ? 'event-failed' : ''}`} key={`${event.timestamp}-${index}`}><time dateTime={event.timestamp}>{event.timestamp.slice(11, 23)}</time><span className="event-indicator"/><code>{event.type}</code><span>{event.taskId ?? 'engine'}{event.sourceTaskId ? ` ← ${event.sourceTaskId}` : ''}{event.failureKind ? ` / ${event.failureKind}` : ''}{event.stage ? ` / ${event.stage}` : ''}</span></div>) : <div className="empty-stream"><span aria-hidden="true">≋</span><p>The channel is quiet.<small>Launch a workflow to receive real engine events.</small></p></div>}</div></section>
        </div><aside className="detail-column">
          <section id="verification" className="panel verification-panel" aria-labelledby="verification-title"><div className="panel-heading"><div><p className="eyebrow">INDEPENDENT ACCEPTANCE</p><h2 id="verification-title">Evidence ledger</h2></div><span className="ledger-icon" aria-hidden="true">⌾</span></div><div className="ledger-task"><span>SELECTED TASK</span><strong>{task?.id ?? '—'}</strong><span className="badge">{task && snapshot ? label(taskState(snapshot, task.id)) : 'Awaiting registry'}</span></div>{task?.acceptanceCriteria.map(criterion => {
            const report = verification?.criteria.find(item => item.criterionId === criterion.id);
            return <div className="criterion" key={criterion.id}><div className="criterion-heading"><span className="criterion-mark" aria-hidden="true">{report?.status === 'passed' ? '✓' : report ? '!' : '◇'}</span><h3>Exact reference match</h3></div><p>{criterion.description}</p><span className="data-label">DETERMINISTIC VERIFIER</span><code className="verifier-name">{criterion.verifierId}</code><span className="data-label">EXPECTED</span><pre>{criterion.expected}</pre><span className="data-label">OBSERVED CANDIDATE</span><pre className={report?.status === 'failed' ? 'failed-output' : ''}>{result && 'output' in result ? result.output : result ? 'No candidate returned' : 'No settled candidate yet'}</pre>{report ? <div className={`verdict ${report.status}`}><strong>{report.status === 'passed' ? '✓ Criterion passed' : report.status === 'review_required' ? 'Human review required' : `Criterion ${report.status}`}</strong><p>{report.reason}</p>{report.evidence.map((evidence, i) => <details key={i}><summary>{evidence.description}</summary><dl><dt>Expected</dt><dd>{evidence.expected}</dd><dt>Actual</dt><dd>{evidence.actual}</dd></dl></details>)}</div> : <p className="ledger-note">{result ? `No verification report: ${result.status === 'failed' ? 'execution failed before verification' : `task ${result.status}`}.` : 'Evidence appears when the run settles. Agent claims cannot authorize completion.'}</p>}</div>;
          })}{result?.status === 'failed' && <div className="failure-reason" role="status"><strong>{label(`${result.failureKind}-failed`)}</strong><p>{result.error}</p></div>}{result && 'reason' in result && <div className="failure-reason"><strong>{label(result.status)}</strong><p>{result.reason}</p>{'stage' in result && <p>Stage: {result.stage} · Scope: {result.scope}</p>}</div>}{run?.error && <p className="failure-reason">{run.error}</p>}</section>
          <section className="panel integration-panel" aria-labelledby="integrations-title"><p className="eyebrow">CONNECTION POLICY</p><h2 id="integrations-title">Integration availability</h2><div className="integration"><span className="integration-glyph">◈</span><div><strong>Offline mock agents</strong><small>Enabled · local simulation</small></div><span className="dot online"/></div><div className="integration"><span className="integration-glyph">⌘</span><div><strong>Codex CLI</strong><small>Library adapter · disabled here</small></div><span className="locked">OFF</span></div><div className="integration"><span className="integration-glyph">◎</span><div><strong>OpenAI API</strong><small>Library adapter · disabled here</small></div><span className="locked">OFF</span></div><p className="integration-note">No live executions are available in this interface. Authentication and installation are not probed.</p></section>
        </aside></div>
        <footer><span>THALA <span className="footer-diamond">◇</span> VERIFICATION-FIRST ORCHESTRATION</span><span>Local session · In-memory results · No automatic retries</span></footer>
      </main>
    </div>
  </div>;
}

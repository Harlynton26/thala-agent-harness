import { useEffect, useState } from 'react';
import type { Snapshot, RoomEntry } from '../server/contracts.js';
import { createClient, type CenterClient } from './api.js';
import { duration, label, taskState } from './view-model.js';
import { LocalAreasView, useLocalAreasController } from './LocalAreas.js';
import { ChangesView, useChangesController } from './Changes.js';
import { GitView, useGitController } from './Git.js';
import { Development, useDevelopment } from './Development.js';
import { useNavigation, views } from './navigation.js';
const defaultClient = createClient();
const entryLabel = (entry: RoomEntry) => entry.kind === 'message' ? entry.role === 'agent' ? 'Agent response' : 'Task request' : entry.kind === 'handoff' ? 'Handoff content' : entry.kind === 'verification' ? 'Verification' : entry.kind === 'human' ? 'Human boundary' : 'Task event';
export function App({ client = defaultClient }: { client?: CenterClient }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [connected, setConnected] = useState(false), [error, setError] = useState(''), [connection, setConnection] = useState(0);
  const [workflowId, setWorkflow] = useState('atlas-survey'), [selectedTask, setSelectedTask] = useState('survey');
  const [busy, setBusy] = useState(false), [now, setNow] = useState(Date.now());
  const [draft, setDraft] = useState(''), [dirty, setDirty] = useState(false), [note, setNote] = useState('');
  const [filter, setFilter] = useState('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const navigation = useNavigation();
  const local = useLocalAreasController({ client: client.local, connected });
  const changes = useChangesController({ client: client.changes, connected });
  const git = useGitController({ client: client.git, connected });
  const development = useDevelopment(client.development, connected);
  const developmentRun = development.state?.current;
  const developing = !!development.state?.current && ['executing','awaiting_changes','applying','awaiting_verification','verifying'].includes(development.state.current.phase);
  const view = navigation.view;
  useEffect(() => {
    const control = new AbortController(); setConnected(false);
    void client.connect(control.signal, value => { if (!control.signal.aborted) { setSnapshot(value); setConnected(true); setError(''); setWorkflow(current => (value.configuration?.workflows ?? value.workflows).some(item => item.id === current) ? current : (value.configuration?.workflows ?? value.workflows)[0]?.id ?? ''); } })
      .catch(reason => { if (!control.signal.aborted) { setConnected(false); setError(reason instanceof Error ? reason.message : 'Local connection failed.'); } });
    return () => control.abort();
  }, [client, connection]);
  const configText = snapshot?.configuration ? JSON.stringify(snapshot.configuration, null, 2) : '';
  useEffect(() => { if (!dirty) setDraft(configText); }, [configText, dirty]);
  const run = snapshot?.run, running = run?.status === 'running';
  const activeTask = run?.events.filter(event => event.type === 'task.started').at(-1)?.taskId;
  useEffect(() => { if (activeTask) setSelectedTask(activeTask); }, [activeTask, run?.startedAt]);
  useEffect(() => { if (!running || !connected) return; setNow(Date.now()); const timer = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(timer); }, [running, connected]);
  const workflow = snapshot?.workflows.find(item => item.id === (run?.workflowId ?? workflowId));
  const task = workflow?.tasks.find(item => item.id === selectedTask) ?? workflow?.tasks[0];
  const result = run?.result?.results.find(item => item.taskId === task?.id);
  const verification = result && 'verification' in result ? result.verification : undefined;
  const elapsed = run ? running && connected ? Math.max(run.durationMs, now - Date.parse(run.startedAt)) : run.durationMs : undefined;
  async function action(operation: () => Promise<void>) { setBusy(true); setError(''); try { await operation(); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Operation failed.'); } finally { setBusy(false); } }
  const entries = run?.room?.filter(entry => filter === 'all' || (filter === 'messages' ? entry.kind === 'message' || entry.kind === 'handoff' || entry.kind === 'human' : entry.kind === filter)) ?? [];
  return <div className="shell">
    <a className="skip-link" href="#main" onClick={event => { event.preventDefault(); navigation.main.current?.focus(); }}>Skip to content</a>
    <header className="app-header"><a className="brand" href="#/workflows" onClick={event => navigation.navigate(event, 'workflows')}><svg viewBox="0 0 40 44" aria-hidden="true"><path d="M20 2 37 12v20L20 42 3 32V12Z M20 10v24M11 15v10l9 5 9-5V15"/></svg>THALA</a><span className={`connection ${connected ? 'online' : ''}`}>{connected ? 'Engine connected' : 'Engine disconnected'}</span><span className="mode">{run?.mode === 'live' ? 'LIVE EXECUTION' : 'OFFLINE SIMULATION'}</span><span className="run-status" role="status">{run && developmentRun && developmentRun.id === run.id ? `${label(developmentRun.phase)} · agents ${duration(elapsed)}` : `${run ? label(run.status) : 'Ready'} · ${duration(elapsed)}`}</span>{running && <button disabled={!connected || busy} onClick={() => void action(() => client.cancel())}>Cancel run</button>}{!running && developing && development.state?.current && <button disabled={!connected || development.busy || development.state.current.phase === 'applying'} onClick={() => void development.action(() => client.development!.cancel(development.state!.current!.id, development.state!.current!.digest))}>Cancel development</button>}</header>
    <nav className="app-navigation" aria-label="Navigation">{views.map(item => <a key={item.id} href={`#/${item.id}`} aria-current={view === item.id ? 'page' : undefined} onClick={event => navigation.navigate(event, item.id)}>{item.label}</a>)}</nav>
    <main id="main" tabIndex={-1} ref={navigation.main} onScroll={navigation.rememberScroll} aria-label={`${views.find(item => item.id === view)!.label} view`}>
      <div className="page-heading"><h1>{views.find(item => item.id === view)!.label}</h1><span className="loopback">Local only</span></div>
      {error && <div className="error-banner" role="alert">{error}{!connected && <button onClick={() => { setError(''); setConnection(value => value + 1); }}>Reconnect</button>}</div>}
      {snapshot?.configurationReviewNeeded && <p className="error-banner">Recovered configuration requires review before execution.</p>}
      {view === 'workflows' && <section className="panel workflow" aria-label="Workflow controls"><h2>Workflow</h2><div className="controls"><label>Workflow to run<select value={workflowId} disabled={running || developing || busy} onChange={event => setWorkflow(event.target.value)}>{(snapshot?.configuration?.workflows ?? snapshot?.workflows ?? []).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button className="primary" disabled={!connected || running || developing || busy || snapshot?.configurationReviewNeeded} onClick={() => void action(() => client.start(workflowId))}>Run workflow</button><button disabled={!connected || !running || busy} onClick={() => void action(() => client.cancel())}>Cancel run</button><span className="run-status" role="status">{run && developmentRun && developmentRun.id === run.id ? `${label(developmentRun.phase)} · agents ${duration(elapsed)}` : `${run ? label(run.status) : 'Ready'} · ${duration(elapsed)}`}</span></div><p className="small muted">Sequential tasks · 120s run budget · default 6s per task · declared review boundaries may use up to 60s</p><h3>Sequential tasks</h3><ol>{(snapshot?.configuration?.workflows ?? snapshot?.workflows)?.find(item => item.id === workflowId)?.tasks.map(item => <li key={item.id}><strong>{item.id}</strong> · {item.agentId}<p className="small muted">{item.instruction}</p></li>)}</ol></section>}
      {view === 'workflows' && <Development controller={development} workflowId={workflowId} tasks={(snapshot?.configuration?.workflows ?? snapshot?.workflows)?.find(item=>item.id===workflowId)?.tasks ?? []}/>}
      {view === 'verification' && <Development controller={development} workflowId={workflowId} tasks={[]} verificationOnly/>}
      {view === 'agents' && <section className="panel" id="registry"><h2>Agents</h2><div className="agents">{snapshot?.agents.map(agent => {
        const assigned = workflow?.tasks.filter(item => item.agentId === agent.id) ?? [];
        const agentTask = assigned.find(item => item.id === activeTask) ?? assigned.find(item => item.id === selectedTask) ?? assigned[0]; const state = agentTask && snapshot ? taskState(snapshot, agentTask.id) : 'registered';
        return <button key={agent.id} className={`agent ${selectedTask === agentTask?.id ? 'selected' : ''}`} aria-label={`Inspect ${agent.name}`} aria-pressed={selectedTask === agentTask?.id} onClick={() => setSelectedTask(agentTask?.id ?? '')}><strong>{agent.name}</strong><span>{agent.role}</span><small>{agent.provider ?? 'offline'} · {agent.mode === 'live' ? 'live' : 'offline'}</small><span className={`badge ${state}`}>{label(state)}</span><small>{agentTask?.id ?? 'No assigned task'} · {duration(agentTask ? run?.taskDurations[agentTask.id] : undefined)}</small></button>;
      }) ?? <p>Connecting…</p>}</div></section>}
      {view === 'agent-room' && <div>
        {run?.boundary && <section className="panel boundary" aria-label="Human intervention"><h2>Human review: {run.boundary.taskId}</h2><p>The task has not been dispatched. Continue with the existing criteria or cancel the run. A note does not change instructions or verification.</p><label>Continuation note (optional)<input value={note} maxLength={256} onChange={event => setNote(event.target.value)}/></label><button className="primary" disabled={!connected || busy || !running} onClick={() => void action(() => client.intervene(run.id!, run.boundary!.id, note))}>Continue task</button></section>}
        <section className="panel room" aria-label="Conversation"><div className="section-heading"><h2>Conversation</h2><span>{run?.events.length ?? 0} events</span><label className="filter">Show<select aria-label="Conversation filter" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All entries</option><option value="messages">Messages and handoffs</option><option value="event">Events</option><option value="verification">Verification</option></select></label></div>
          {run?.recovered && <p className="notice">Recovered from durable local history. No execution was resumed.</p>}
          {run?.id && <p className="small muted">Run {run.id}</p>}
          <div role="log" aria-label="Agent Room entries" aria-live="off" tabIndex={0}><ol className="entries">{entries.map(entry => <li key={entry.sequence} data-sequence={entry.sequence} className={`entry ${entry.kind}`}><div className="entry-heading"><span className="sequence">{String(entry.sequence).padStart(2, '0')}</span><strong>{entryLabel(entry)}</strong><span>{entry.agentId ?? entry.taskId ?? 'engine'}</span><time dateTime={entry.timestamp}>{entry.timestamp.slice(11, 19)}</time>{entry.redacted && <span className="badge">Redacted</span>}</div><pre>{entry.text}</pre>{entry.detail !== undefined && <details><summary>Recorded details</summary><pre>{JSON.stringify(entry.detail, null, 2)}</pre></details>}</li>)}</ol>{!entries.length && <p className="empty">{run?.room?.length ? 'No entries match this filter.' : 'No exchanged messages yet. Run a workflow to begin.'}</p>}</div>
          {!run?.room && run?.events.map((event, index) => <p key={index}><code>{event.type}</code> {event.taskId}</p>)}
        </section>
      </div>}
        {view === 'verification' && <section className="panel" id="verification"><h2>Verification</h2><label>Task<select aria-label="Verification task" value={task?.id ?? ''} onChange={event => setSelectedTask(event.target.value)}>{workflow?.tasks.map(item => <option key={item.id} value={item.id}>{item.id}</option>)}</select></label>{task?.acceptanceCriteria.map(criterion => {
          const report = verification?.criteria.find(item => item.criterionId === criterion.id);
          return <div className="criterion" key={criterion.id}><h3>{criterion.description}</h3><p className="small"><code>{criterion.verifierId}</code> · {criterion.referenceId ?? 'Reference not established'}</p><span className="small muted">Expected</span><pre>{criterion.expected}</pre><span className="small muted">Observed candidate</span><pre>{result && 'output' in result ? result.output : 'No settled candidate yet'}</pre>{report ? <div className={`verdict ${report.status}`}><strong>{report.status === 'passed' ? '✓ Criterion passed' : report.status === 'review_required' ? 'Human review required' : `Criterion ${report.status}`}</strong><p>{report.reason}</p>{report.evidence.map((evidence, index) => <details key={index}><summary>{evidence.description}</summary><p>Expected: {evidence.expected}</p><p>Actual: {evidence.actual}</p></details>)}{report.provenance && <details><summary>Evidence provenance</summary><pre>{JSON.stringify(report.provenance, null, 2)}</pre></details>}</div> : <p className="muted small">{result ? `No verification report: task ${result.status}.` : 'Verification appears after the run settles.'}</p>}</div>;
        })}{result?.status === 'failed' && <p className="error-banner">{result.error}</p>}{result && 'reason' in result && <p>{result.reason}{'stage' in result && <> · Stage: {result.stage} · Scope: {result.scope}</>}</p>}{run?.error && <p role="alert" className="error-banner">{run.error}</p>}</section>}
        {view === 'logs' && <><section className="panel" id="history"><h2>History</h2><label>Saved run<select aria-label="Saved run" value={run?.id ?? ''} disabled={!connected || running || busy} onChange={event => { if (event.target.value) void action(() => client.select(event.target.value)); }}><option value="">Select a run</option>{snapshot?.history?.map(item => <option key={item.id} value={item.id}>{item.workflowId} · {label(item.status)} · {item.startedAt.slice(11, 19)}</option>)}</select></label><p className="small muted">Latest 20 runs. Stored locally; interrupted work is never resumed automatically.</p></section>
        <section className="panel"><h2>Execution events</h2><ol className="entries">{run?.events.map((event, index) => <li className="entry" key={index}><pre>{JSON.stringify(event, null, 2)}</pre></li>)}</ol>{!run?.events.length && <p>No execution events recorded.</p>}</section></>}
        {view === 'settings' && <><section className="panel"><h2>Connections</h2>{snapshot?.connections?.map(item => <div className="connection-row" key={item.id}><strong>{item.provider}</strong><span>{item.mode} · {item.enabled ? 'Enabled' : 'Disabled'}</span><small>{item.permissions} · {item.capabilities.join(', ')}</small></div>) ?? <p>Offline agents enabled. Live integrations disabled.</p>}<p className="small muted">Executables, credentials, and permission policies stay with the host. Configuration cannot grant access.</p></section>

      <section className="panel" id="configuration"><h2>Configuration</h2><p className="muted">Define agent names, roles, instructions, host connections, and sequential workflows. Every handoff needs a contract; every task needs established acceptance criteria. Host policy controls available connections. Live development requires separate scoped approval.</p><details open={editorOpen} onToggle={event => setEditorOpen(event.currentTarget.open)}><summary>Edit agents and workflows</summary><label htmlFor="configuration-json">Agent and workflow configuration (JSON)</label><textarea id="configuration-json" spellCheck={false} value={draft} maxLength={65536} onChange={event => { setDirty(true); setDraft(event.target.value); }}/><div className="controls"><button className="primary" disabled={!connected || running || busy || !dirty} onClick={() => void action(async () => { await client.configure(JSON.parse(draft)); setDirty(false); })}>Validate and save</button><button disabled={running || busy || !dirty} onClick={() => { setDirty(false); setDraft(configText); }}>Discard edits</button><span className="small muted">No credentials, executable paths, or permission fields.</span></div></details></section></>}
      {(view === 'workspace' || view === 'preview') && <LocalAreasView controller={local} area={view}/>}
      {view === 'changes' && <ChangesView controller={changes}/>}
      {view === 'git' && <GitView controller={git}/>}
      <footer>THALA · Local durable history · No automatic retries</footer>
    </main>
  </div>;
}

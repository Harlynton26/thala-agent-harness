/** Manual offline browser/demo fixture. Never imported by the application launcher. */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { LocalExecutionHistory } from '../../../dist/src/history.js';
import { LocalAccess } from '../local-access.js';
import { ChangeService } from '../changes.js';
import { GitService } from '../git-service.js';
import { CommandController } from '../controller.js';
import { startCommandServer } from '../server.js';
const executable = process.env.THALA_TEST_GIT; if (!executable) throw new Error('Select an absolute THALA_TEST_GIT executable for isolated fixtures');
const temporary = mkdtempSync(join(tmpdir(), 'thala-git-browser-')), root = join(temporary, 'project'), remote = join(temporary, 'fixture-remote.git'), hooks = join(temporary, 'empty-hooks'); mkdirSync(root); mkdirSync(hooks);
const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => ['PATH','SYSTEMROOT','WINDIR','TEMP','TMP'].includes(name.toUpperCase()))); Object.assign(environment, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_TERMINAL_PROMPT: '0' });
const git = (...args: string[]) => { const result = spawnSync(executable, ['-c', `core.hooksPath=${hooks}`, '-c', 'commit.gpgSign=false', ...args], { cwd: root, env: environment, shell: false, windowsHide: true, encoding: 'utf8' }); if (result.status !== 0) throw new Error('Isolated fixture setup failed'); };
git('init', '--quiet', '-b', 'main'); writeFileSync(join(root, 'example.ts'), 'export const greeting = "Hello";\n'); git('add', 'example.ts'); git('-c', 'user.name=Offline fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'Isolated baseline'); git('init', '--quiet', '--bare', remote); git('remote', 'add', 'origin', remote); writeFileSync(join(root, 'example.ts'), 'export const greeting = "Hello, THALA";\n'); writeFileSync(join(root, 'notes.txt'), 'Isolated Git fixture. No GitHub contact.\n');
const history = new LocalExecutionHistory(join(temporary, 'history')); const access = new LocalAccess({ workspaces: [{ id: 'project', name: 'ISOLATED GIT FIXTURE', path: root }], previews: [] }, history); await access.connectWorkspace('project');
const service = new GitService(access, history, executable, { localWorkspaces: ['project'], author: { name: 'Offline fixture', email: 'fixture@example.invalid' }, credentialHelper: null, destinations: [] }, [{ workspaceId: 'project', remote: 'origin', path: remote, branch: 'main' }]);
const inspectForApproval = async () => { const state = await service.inspect(); if(!state.available || !state.fingerprint) throw new Error(`Fixture inspection unavailable (${state.diagnostic ?? 'unknown'}); no action prepared`); return state; };
if (process.argv.includes('--demo')) {
  try {
    let state = await inspectForApproval(); const stage = await service.prepare('stage', { fingerprint: state.fingerprint, paths: ['example.ts'] }); await service.approve(stage.action.id, stage.action.digest);
    state = await inspectForApproval(); const commit = await service.prepare('commit', { fingerprint: state.fingerprint, message: 'Explicit isolated offline demo commit' }); const committed = await service.approve(commit.action.id, commit.action.digest);
    state = await inspectForApproval(); const push = await service.prepare('push', { fingerprint: state.fingerprint, remote: 'origin' }); const pushed = await service.approve(push.action.id, push.action.digest);
    console.log(JSON.stringify({ mode: 'isolated-offline-fixture', approvals: 'Simulated humans only within this disposable fixture', commit: committed.evidence, push: pushed.evidence, actions: (await service.actions()).map(item => ({ kind: item.action.kind, status: item.status })) }, null, 2));
  } finally { if (dirname(resolve(temporary)) !== resolve(tmpdir()) || !basename(temporary).startsWith('thala-git-browser-')) throw new Error('Unexpected fixture cleanup target'); rmSync(temporary, { recursive: true, force: true }); }
} else {
  const app = await startCommandServer({ port: 0, staticRoot: fileURLToPath(new URL('../../dist/', import.meta.url)), controller: new CommandController({ agentMs: 1, verifierMs: 1 }, { history }), localAccess: access, changes: new ChangeService(access, history, executable), git: service });
  console.log(JSON.stringify({ fixture: true, origin: app.origin, workspace: root, remote })); let closing = false;
  const close = () => { if (closing) return; closing = true; void (async () => { await app.close(); if (dirname(resolve(temporary)) !== resolve(tmpdir()) || !basename(temporary).startsWith('thala-git-browser-')) throw new Error('Unexpected cleanup target'); rmSync(temporary, { recursive: true, force: true }); })(); }; process.once('SIGINT', close); process.once('SIGTERM', close);
}

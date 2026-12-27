/** Manually launched browser fixture. No real workspace, provider, or development server. */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { LocalExecutionHistory } from '../../../dist/src/history.js';
import { LocalAccess } from '../local-access.js';
import { ChangeService } from '../changes.js';
import { startCommandServer } from '../server.js';
import { CommandController } from '../controller.js';
const temporary = mkdtempSync(join(tmpdir(), 'thala-change-browser-')); const root = join(temporary, 'project'); mkdirSync(root); writeFileSync(join(root, 'example.ts'), 'export const greeting = "Hello";\n');
const history = new LocalExecutionHistory(join(temporary, 'history')); const access = new LocalAccess({ workspaces: [{ id: 'project', name: 'ISOLATED EDITING FIXTURE', path: root }], previews: [] }, history); await access.connectWorkspace('project');
const changes = new ChangeService(access, history);
await changes.propose({ kind: 'agent', id: 'offline-diff-fixture' }, { files: [{ path: 'example.ts', content: 'export const greeting = "Hello, THALA";\n' }, { path: 'notes.txt', content: 'Isolated offline fixture.\nHuman approval precedes file writes.\n' }] });
const app = await startCommandServer({ port: 0, staticRoot: fileURLToPath(new URL('../../dist/', import.meta.url)), controller: new CommandController({ agentMs: 1, verifierMs: 1 }, { history }), localAccess: access, changes });
console.log(JSON.stringify({ fixture: true, origin: app.origin, workspace: root }));
let closing = false;
const close = () => { if (closing) return; closing = true; void (async () => { await app.close(); if (dirname(resolve(temporary)) !== resolve(tmpdir()) || !basename(temporary).startsWith('thala-change-browser-')) throw new Error('Unexpected fixture cleanup target'); rmSync(temporary, { recursive: true, force: true }); })(); };
process.once('SIGINT', close); process.once('SIGTERM', close);

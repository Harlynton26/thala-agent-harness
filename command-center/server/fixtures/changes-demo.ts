/** Offline demonstration: all writes are confined to an isolated temporary project. */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { LocalExecutionHistory } from '../../../dist/src/history.js';
import { LocalAccess } from '../local-access.js';
import { ChangeService } from '../changes.js';
const temporary = mkdtempSync(join(tmpdir(), 'thala-change-demo-'));
try {
  const root = join(temporary, 'project'); mkdirSync(root); writeFileSync(join(root, 'example.ts'), 'export const value = 1;\n');
  const history = new LocalExecutionHistory(join(temporary, 'history'));
  const access = new LocalAccess({ workspaces: [{ id: 'project', name: 'Isolated offline fixture', path: root }], previews: [] }, history); await access.connectWorkspace('project');
  const service = new ChangeService(access, history); const proposed = await service.offlineExample();
  assert.equal(proposed.status, 'proposed');
  // Simulated human approval for this isolated test only; the application requires a real UI action.
  const applied = await service.approveAndApply(proposed.proposal.id, proposed.proposal.digest, proposed.proposal.files.map(item => item.path));
  assert.ok(applied.evidence.every(item => item.passed)); await assert.rejects(service.approveAndApply(proposed.proposal.id, proposed.proposal.digest, proposed.proposal.files.map(item => item.path)));
  const stale = await service.propose({ kind: 'agent', id: 'offline-fixture' }, { files: [{ path: 'example.ts', content: 'export const value = 2;\n' }] }); writeFileSync(join(root, 'example.ts'), 'human change\n');
  await assert.rejects(service.approveAndApply(stale.proposal.id, stale.proposal.digest, ['example.ts'])); assert.equal(readFileSync(join(root, 'example.ts'), 'utf8'), 'human change\n');
  console.log(JSON.stringify({ mode: 'isolated-offline-fixture', approval: 'simulated human in fixture only', status: applied.status, evidence: applied.evidence, duplicateBlocked: true, staleBlocked: true, records: history.readRecords().length }, null, 2));
} finally {
  if (dirname(resolve(temporary)) !== resolve(tmpdir()) || !basename(temporary).startsWith('thala-change-demo-')) throw new Error('Unexpected fixture cleanup target');
  rmSync(temporary, { recursive: true, force: true });
}

/** Isolated process-interruption test only; never imported by the application. */
import { LocalExecutionHistory } from '../../../dist/src/history.js';
import { LocalAccess } from '../local-access.js';
import { ChangeService } from '../changes.js';
const [root, directory, id, digest] = process.argv.slice(2);
if (!root || !directory || !id || !digest) throw new Error('Fixture arguments required');
const history = new LocalExecutionHistory(directory);
const access = new LocalAccess({ workspaces: [{ id: 'project', name: 'Isolated fixture', path: root }], previews: [] }, history);
const write = access.writeChange.bind(access);
access.writeChange = async (...args) => { await write(...args); process.exit(73); };
const service = new ChangeService(access, history); const view = (await service.list()).find(item => item.proposal.id === id);
if (!view) throw new Error('Fixture proposal missing');
await service.approveAndApply(id, digest, view.proposal.files.map(item => item.path));

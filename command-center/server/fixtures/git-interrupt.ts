/** Test-only process interruption immediately before a successful Git audit outcome. */
import { LocalExecutionHistory } from '../../../dist/src/history.js';
import { LocalAccess } from '../local-access.js';
import { GitService } from '../git-service.js';
const [root, remote, directory, executable, id, digest] = process.argv.slice(2); if (!root || !remote || !directory || !executable || !id || !digest) throw new Error('Isolated fixture arguments required');
const history = new LocalExecutionHistory(directory); const record = history.record.bind(history);
history.record = (kind, identity, payload) => { if (kind === 'git.completed') process.exit(73); record(kind, identity, payload); };
const access = new LocalAccess({ workspaces: [{ id: 'project', name: 'Isolated Git fixture', path: root }], previews: [] }, history);
const service = new GitService(access, history, executable, { localWorkspaces: ['project'], author: { name: 'Offline fixture', email: 'fixture@example.invalid' }, credentialHelper: null, destinations: [] }, [{ workspaceId: 'project', remote: 'origin', path: remote, branch: 'main' }]);
await service.approve(id, digest);

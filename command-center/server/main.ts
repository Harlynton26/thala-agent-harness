import { fileURLToPath } from 'node:url';
import { startCommandServer } from './server.js';
import { LocalExecutionHistory } from '../../dist/src/history.js';
import { CommandController } from './controller.js';
import { LocalAccess, loadLocalApprovals } from './local-access.js';
const repository = fileURLToPath(new URL('../../', import.meta.url));
const history = new LocalExecutionHistory(fileURLToPath(new URL('../../.state/agent-room/', import.meta.url)));
const app = await startCommandServer({ staticRoot: fileURLToPath(new URL('../dist/', import.meta.url)), controller: new CommandController(undefined, { history }), localAccess: new LocalAccess(await loadLocalApprovals(repository), history) });
console.log(`THALA: ${app.origin} (offline agents; local durable history)`);
let closing = false;
const close = () => {
  if (closing) return;
  closing = true;
  void app.close().catch(() => { process.exitCode = 1; });
};
process.once('SIGINT', close);
process.once('SIGTERM', close);

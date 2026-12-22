import { fileURLToPath } from 'node:url';
import { startCommandServer } from './server.js';
import { LocalExecutionHistory } from '../../dist/src/history.js';
import { CommandController } from './controller.js';
const app = await startCommandServer({ staticRoot: fileURLToPath(new URL('../dist/', import.meta.url)), controller: new CommandController(undefined, { history: new LocalExecutionHistory(fileURLToPath(new URL('../../.state/agent-room/', import.meta.url))) }) });
console.log(`THALA: ${app.origin} (offline agents; local durable history)`);
let closing = false;
const close = () => {
  if (closing) return;
  closing = true;
  void app.close().catch(() => { process.exitCode = 1; });
};
process.once('SIGINT', close);
process.once('SIGTERM', close);

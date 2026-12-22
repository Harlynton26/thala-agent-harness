import { fileURLToPath } from 'node:url';
import { startCommandServer } from './server.js';
const app = await startCommandServer({ staticRoot: fileURLToPath(new URL('../dist/', import.meta.url)) });
console.log(`THALA Command Center: ${app.origin} (offline mocks only)`);
let closing = false;
const close = () => {
  if (closing) return;
  closing = true;
  void app.close().catch(() => { process.exitCode = 1; });
};
process.once('SIGINT', close);
process.once('SIGTERM', close);

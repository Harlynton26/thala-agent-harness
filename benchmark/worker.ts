import { executeScenario } from './scenarios.js';
import { startMeasurement } from './measure.js';

// Defense against accidental fetch in a future fixture. Not an OS network sandbox.
globalThis.fetch = async () => { throw new Error('Network fetch is disabled in reliability fixtures'); };
const finish = startMeasurement();
try {
  const observation = await executeScenario(process.argv[2] ?? '');
  process.send?.({ kind: 'result', observation, measurements: finish() });
} catch (error) {
  finish();
  process.send?.({ kind: 'error', reason: error instanceof Error ? error.message : 'Unknown fixture error' });
  process.exitCode = 1;
} finally { process.disconnect?.(); }

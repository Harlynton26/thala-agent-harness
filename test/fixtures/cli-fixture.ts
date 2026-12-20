import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const mode = args[0] ?? 'success';
if (mode === 'codex' && args[1] === '--version') {
  console.log('codex-cli 0.179.0');
} else if (mode === 'codex' && args[1] === 'exec' && args[2] === '--help') {
  console.log(process.env.THALA_FIXTURE_MODE === 'unsupported' ? 'unsupported CLI' : '--sandbox read-only --json --ephemeral --color --cd PROMPT stdin');
} else if (mode === 'args') {
  console.log(JSON.stringify(args.slice(1)));
} else if (mode === 'environment') {
  console.log(JSON.stringify({ secret: process.env.THALA_TEST_SECRET ?? null, apiKey: process.env.OPENAI_API_KEY ?? null, nodeOptions: process.env.NODE_OPTIONS ?? null }));
} else if (mode === 'large-stdout' || mode === 'large-stderr') {
  (mode === 'large-stdout' ? process.stdout : process.stderr).write('x'.repeat(1_048_576));
  setInterval(() => {}, 1000);
} else if (mode === 'hang' || mode === 'late') {
  writeFileSync(join(process.cwd(), 'started.json'), JSON.stringify({ pid: process.pid }));
  if (mode === 'late') process.on('SIGTERM', () => { process.stdout.write('4'); process.exit(0); });
  setInterval(() => {}, 1000);
} else if (mode === 'nonzero') {
  process.stdout.write('candidate');
  process.stderr.write(process.env.THALA_TEST_SECRET ?? 'failure diagnostics');
  process.exitCode = 7;
} else if (mode === 'unicode') {
  for (const byte of Buffer.from('héllo 🐬')) process.stdout.write(Buffer.from([byte]));
} else if (mode === 'codex') {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk: string) => { input += chunk; });
  process.stdin.on('end', () => {
    writeFileSync(join(process.cwd(), 'invocation.json'), JSON.stringify({ args: args.slice(1), input }));
    const response = process.env.THALA_FIXTURE_MODE ?? 'success';
    if (response === 'malformed') { console.log('not json'); return; }
    if (response === 'nonzero') { process.stderr.write('provider diagnostic'); process.exitCode = 9; return; }
    console.log(JSON.stringify({ type: 'thread.started', thread_id: 'fixture-thread' }));
    console.log(JSON.stringify({ type: 'turn.started' }));
    if (response === 'failed') { console.log(JSON.stringify({ type: 'turn.failed', error: { message: 'untrusted provider failure' } })); return; }
    if (response !== 'missing') console.log(JSON.stringify({ type: 'item.completed', item: { id: 'answer', type: 'agent_message', text: response === 'wrong' ? '5' : '4' } }));
    console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 0, output_tokens: 0 } }));
  });
} else if (mode === 'json') {
  let input = '';
  process.stdin.on('data', chunk => { input += String(chunk); });
  process.stdin.on('end', () => { const request = JSON.parse(input) as { input: string }; console.log(JSON.stringify({ text: request.input })); });
} else {
  process.stdout.write('4');
  process.stderr.write('fixture diagnostics');
}

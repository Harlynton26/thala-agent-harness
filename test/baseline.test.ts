import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../../benchmark/', import.meta.url);
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
test('original Phase 3B baseline bytes remain unchanged, including all failed trials', () => {
  const bytes = readFileSync(new URL('baselines/phase-3b/results.json', root));
  assert.equal(hash(bytes), '4371a1a363dd3d15fe0ce270142a4017c22f824ef6a413928f8b63032457a965');
  assert.equal(hash(readFileSync(new URL('baselines/phase-3b/report.md', root))), 'cd78b5e80eee7a5c8a948d18de48af66ba88527654bf159d82040ea507a26ef0');
  const result = JSON.parse(bytes.toString('utf8')) as { trials: unknown[]; summary: object };
  assert.equal(result.trials.length, 96);
  assert.deepEqual(result.summary, { correct_acceptance: 9, correct_rejection: 60, false_acceptance: 24, false_rejection: 3, harness_errors: 0, operational_failures: 24 });
});
test('original benchmark fixture, reference and scorer source are pinned independently of the engine', () => {
  const manifest = JSON.parse(readFileSync(new URL('baselines/phase-3b/manifest.json', root), 'utf8')) as { fixtureLfSha256: Record<string, string> };
  for (const [name, expected] of Object.entries(manifest.fixtureLfSha256)) {
    assert.equal(hash(readFileSync(new URL(name, root), 'utf8').replace(/\r\n/g, '\n')), expected, name);
  }
});

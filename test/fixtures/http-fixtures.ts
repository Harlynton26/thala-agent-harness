import type { HttpResponse, HttpTransport } from '../../src/index.js';

export function openAIResponse(text = '4', usage: unknown = { input_tokens: 10, output_tokens: 3, total_tokens: 13, input_tokens_details: { cached_tokens: 2 }, output_tokens_details: { reasoning_tokens: 1 } }) {
  return { object: 'response', status: 'completed', error: null, incomplete_details: null,
    output: [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text }] }], usage };
}

export function fixtureResponse(payload: unknown, options: { status?: number; headers?: Record<string, string>; onCancel?: () => void; raw?: Uint8Array } = {}): HttpResponse {
  const bytes = options.raw ?? new TextEncoder().encode(JSON.stringify(payload));
  return { status: options.status ?? 200, headers: { 'content-type': 'application/json', ...options.headers },
    body: (async function* () { yield bytes; })(), cancel() { options.onCancel?.(); } };
}

export function offline(payload: unknown): HttpTransport {
  return { mode: 'offline', async send() { return fixtureResponse(payload); } };
}

export interface HttpRequest {
  readonly url: string;
  readonly method: "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal: AbortSignal;
}

export interface HttpResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: AsyncIterable<Uint8Array>;
  /** Must return promptly and stop/discard pending body reads. */
  cancel(): void;
}

/** Trusted injected implementations must label offline fixtures truthfully. */
export interface HttpTransport {
  readonly mode: "live" | "offline";
  send(request: HttpRequest): Promise<HttpResponse>;
}

/** Native fetch: one request, no redirect following, credential cookies, or retry loop. */
export class FetchHttpTransport implements HttpTransport {
  readonly mode = "live" as const;
  async send(request: HttpRequest): Promise<HttpResponse> {
    const response = await fetch(request.url, {
      method: request.method,
      headers: { ...request.headers },
      body: request.body,
      signal: request.signal,
      redirect: "manual",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    const reader = response.body?.getReader();
    let cancelled = false;
    return {
      status: response.status,
      headers: Object.freeze(Object.fromEntries(response.headers.entries())),
      body: (async function* () {
        if (!reader) return;
        while (!cancelled) {
          const chunk = await reader.read();
          if (chunk.done) return;
          yield chunk.value;
        }
      })(),
      cancel() {
        if (cancelled) return;
        cancelled = true;
        if (reader) {
          void reader.cancel().then(
            () => {
              try {
                reader.releaseLock();
              } catch {}
            },
            () => {
              try {
                reader.releaseLock();
              } catch {}
            },
          );
        }
      },
    };
  }
}

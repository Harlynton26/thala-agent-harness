import { afterEach, expect, it, vi } from "vitest";
import { createClient, parseSnapshot } from "./api.js";
const snapshot = { agents: [], workflows: [], run: null };
afterEach(() => vi.unstubAllGlobals());
it("rejects malformed snapshots", () => {
  for (const value of [null, [], {}, { agents: {}, workflows: [], run: null }])
    expect(() => parseSnapshot(value)).toThrow();
});
it("rejects unordered history and unsupported human-boundary state", () => {
  const run = {
    workflowId: "custom",
    status: "succeeded",
    durationMs: 1,
    startedAt: "",
    taskDurations: {},
    events: [],
  };
  expect(() =>
    parseSnapshot({
      ...snapshot,
      run: {
        ...run,
        room: [
          {
            sequence: 2,
            kind: "message",
            role: "agent",
            text: "late",
            timestamp: "",
            redacted: false,
          },
        ],
      },
    }),
  ).toThrow("unordered");
  expect(() =>
    parseSnapshot({ ...snapshot, run: { ...run, boundary: { id: "stale", taskId: "step" } } }),
  ).toThrow("boundary");
});
it("configuration, intervention and history requests use bounded authenticated POSTs without replay", async () => {
  const fetcher = vi.fn().mockImplementation(async () => new Response("{}", { status: 202 }));
  vi.stubGlobal("fetch", fetcher);
  const client = createClient();
  await client.configure({ agents: [], workflows: [] });
  await client.intervene("room", "boundary", "human note");
  await client.select("saved-room");
  expect(fetcher.mock.calls.map((call) => call[0])).toEqual([
    "/api/configuration",
    "/api/runs/current/continue",
    "/api/history/select",
  ]);
  expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toEqual({
    roomId: "room",
    boundaryId: "boundary",
    note: "human note",
  });
  expect(
    fetcher.mock.calls.every((call) => call[1].method === "POST" && call[1].credentials === "omit"),
  ).toBe(true);
});
it("does not retry a failed session request", async () => {
  const fetcher = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", fetcher);
  await expect(createClient().connect(new AbortController().signal, vi.fn())).rejects.toThrow(
    "offline",
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("streams split SSE frames and sends a header token instead of URL credentials", async () => {
  const wire = `: heartbeat\n\nevent: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(wire.slice(0, 33)));
      controller.enqueue(new TextEncoder().encode(wire.slice(33)));
      controller.close();
    },
  });
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ token: "fixture-token", snapshot })))
    .mockResolvedValueOnce(
      new Response(stream, { headers: { "content-type": "text/event-stream" } }),
    )
    .mockResolvedValue(new Response("{}", { status: 202 }));
  vi.stubGlobal("fetch", fetcher);
  const client = createClient();
  const receive = vi.fn();
  await expect(client.connect(new AbortController().signal, receive)).rejects.toThrow(
    "disconnected",
  );
  expect(receive).toHaveBeenCalledTimes(1);
  await client.start("atlas-survey");
  await client.cancel();
  expect(fetcher.mock.calls[1]![0]).toBe("/api/events");
  expect(fetcher.mock.calls[1]![1].headers["x-thala-token"]).toBe("fixture-token");
  expect(fetcher.mock.calls[2]![1].body).toBe('{"workflow":"atlas-survey"}');
  expect(fetcher.mock.calls[3]![1].body).toBe("{}");
  expect(fetcher.mock.calls.every((call) => !String(call[0]).includes("fixture-token"))).toBe(true);
});
it("bounds event buffers and rejects malformed streamed JSON", async () => {
  for (const wire of ["x".repeat(131073), "event: snapshot\ndata: {bad}\n\n"]) {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(wire));
        controller.close();
      },
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ token: "fixture", snapshot })))
        .mockResolvedValueOnce(new Response(stream)),
    );
    await expect(createClient().connect(new AbortController().signal, vi.fn())).rejects.toThrow();
  }
});
it("reports rejected start/cancel requests without automatic retry", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 409 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(createClient().start("atlas-survey")).rejects.toThrow("state changed");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

function sessionResponse() {
  return new Response(JSON.stringify({ token: "fixture", snapshot }));
}
it("does not claim readiness from the session if the stream is rejected", async () => {
  const receive = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(sessionResponse())
      .mockResolvedValueOnce(new Response("{}", { status: 403 })),
  );
  await expect(createClient().connect(new AbortController().signal, receive)).rejects.toThrow(
    "Event stream unavailable",
  );
  expect(receive).not.toHaveBeenCalled();
});
it("bounds a stalled handshake and releases its timer", async () => {
  vi.useFakeTimers();
  try {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const outcome = expect(
      createClient().connect(new AbortController().signal, vi.fn()),
    ).rejects.toThrow("stalled");
    await vi.advanceTimersByTimeAsync(5000);
    await outcome;
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
it("detects silent streams, then reconnects with a fresh session without replaying a run", async () => {
  vi.useFakeTimers();
  try {
    const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
    const wire = "event: snapshot\ndata: " + JSON.stringify(snapshot) + "\n\n";
    const fetcher = vi.fn(async (path: string) =>
      path === "/api/session"
        ? sessionResponse()
        : new Response(
            new ReadableStream<Uint8Array>({
              start(c) {
                streams.push(c);
                c.enqueue(new TextEncoder().encode(wire));
              },
            }),
            { headers: { "content-type": "text/event-stream" } },
          ),
    );
    vi.stubGlobal("fetch", fetcher);
    const receive = vi.fn();
    const client = createClient();
    const outcome = expect(client.connect(new AbortController().signal, receive)).rejects.toThrow(
      "stalled",
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(receive).toHaveBeenCalledTimes(1);
    streams[0]!.enqueue(new TextEncoder().encode(": heartbeat\n\n"));
    await vi.advanceTimersByTimeAsync(30000);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(15000);
    await outcome;
    const caller = new AbortController();
    const reconnected = client.connect(caller.signal, receive).catch(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(receive).toHaveBeenCalledTimes(2);
    caller.abort();
    await reconnected;
    expect(vi.getTimerCount()).toBe(0);
    expect(fetcher.mock.calls.filter((call) => call[0] === "/api/session")).toHaveLength(2);
    expect(fetcher.mock.calls.some((call) => call[0].includes("/api/runs"))).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
it("cancels a pending read on caller abort without publishing a stale snapshot", async () => {
  const caller = new AbortController();
  const receive = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(sessionResponse())
      .mockResolvedValueOnce(
        new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } }),
      ),
  );
  const pending = createClient()
    .connect(caller.signal, receive)
    .catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 0));
  caller.abort();
  await pending;
  expect(receive).not.toHaveBeenCalled();
});

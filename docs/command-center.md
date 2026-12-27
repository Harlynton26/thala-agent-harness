# THALA Command Center · Phase 3A

Historical Phase 3A design. The current interface is [THALA Agent Room](agent-room.md), with configurable offline workflows and durable local conversation history. Fixed-workflow/in-memory descriptions below apply to that earlier checkpoint.

## Scope and setup

An optional local application consumes THALA's existing orchestration engine. React, React DOM, Vite, and interface test dependencies are confined to `command-center/package.json` and its lockfile. The root engine retains zero runtime dependencies, its existing public API, CLI/API adapters, and standalone demonstrations. No engine source files were changed in Phase 3A.

Use Node.js 22.12 or newer supported by Vite 7 (validated here on Windows, Node.js 26.12.1). From the repository root:

```sh
npm ci
npm ci --prefix command-center
npm run typecheck
npm test
npm run center:test
npm run center
```

The final command compiles the core, strictly checks and bundles the interface, compiles the local server, and starts **http://127.0.0.1:4173**. Use the exact IPv4 loopback address; `localhost` and alternate Host headers are intentionally rejected. There is no configurable public bind address. Ctrl+C aborts active work, closes event streams, and stops the server. A port conflict is a startup error rather than a silent port change. Vite is a build tool here; a separate development server or proxy is not required.

`npm run center:build` builds without starting. To start an already built copy, use `npm --prefix command-center start`. `npm run center:test` builds the core, then runs server tests and Vitest interface tests. Root tests and demonstrations remain separately runnable, without installing the UI.

Official setup references: [React application guidance](https://react.dev/learn/creating-a-react-app) and [Vite guide and Node requirements](https://vite.dev/guide/). This limited client uses Vite directly, without a full-stack framework, router, component library, icon package, provider SDK, or external asset/font requests.

## Application boundaries

```mermaid
flowchart LR
  UI[React interface] -->|Fixed JSON requests| HTTP[Loopback Node server]
  HTTP --> C[Application controller]
  C --> E[Existing sequential orchestrator]
  E --> M[Deterministic mock agents]
  E --> V[Independent text.equals verifier]
  E -->|Real structured events| C
  C -->|Bounded snapshots via SSE| UI
```

- `command-center/server/contracts.ts` defines application snapshots and the two permitted workflow IDs. It imports the engine's existing result/event/task types.
- `server/controller.ts` assembles a fresh fixed registry, `MockAgent` instances, a deterministic offline adapter, and an independent verifier per run. It calls the unmodified engine with a 20-second run budget and six-second task budgets. Cancellation calls the run's AbortController; the engine owns acceptance, deadlines, failure classifications, and handoff gating.
- `server/server.ts` uses only built-in Node modules. It serves the preloaded Vite build and four fixed API paths. It has no subprocess, provider, credential, dynamic filesystem, or user-authored task endpoint.
- `src/api.ts` consumes fetch-based server-sent events, enabling a session token in a header rather than a query string. It validates the snapshot envelope and caps its frame buffer. It does not retry or reconnect automatically.
- `src/App.tsx` and `src/view-model.ts` derive statuses, verified counts, handoffs, event counts, and durations from actual engine snapshots and results. There are no fabricated utilization, cost, throughput, or provider statistics. Agent outputs are rendered as React text, never HTML.

The browser can disconnect without cancelling a run; reconnect explicitly to retrieve the current in-memory state. Cancellation is an explicit separate action. Control actions are disabled while disconnected. Closing the server cancels active work. Multiple local tabs observe and control the same single active run; starting another active run returns HTTP 409. Only the latest run is retained, with at most 128 events. Restarting or launching a new run discards the preceding application snapshot.

## Workflows and evidence

**Signal survey:** ORACLE returns `SIGNAL: ATLAS-07`, NAUTILUS returns `PATTERN: STABLE`, and AEGIS returns `REPORT: VERIFIED`. Every task has an explicit exact-reference acceptance criterion. The next task receives a handoff only after independent verification passes.

**Verification challenge:** NAUTILUS instead returns the incorrect, nonempty `PATTERN: UNCONFIRMED`. The same verifier compares it against `PATTERN: STABLE`; the task fails verification, its expected/actual evidence and failure reason are retained, and AEGIS is skipped. A well-formed agent response cannot authorize completion.

Mock execution deliberately waits 1.8 seconds and verification 0.35 seconds per task to make progression and cancellation observable. These are simulated pacing delays, not measured model performance. Task and final run durations are measured with the server's monotonic clock and include verification. The active run display extrapolates elapsed time from its start timestamp; the final measurement is authoritative. The UI uses one 500ms timer only while connected to an active run. No animation loop, WebGL, canvas, or idle polling is used.

Engine events arrive during the run. Full candidate outputs and verification reports are available only after the engine returns its final result; the ledger explicitly says so beforehand. Expand “Exact text comparison” to inspect actual evidence. Selecting an agent changes the ledger only. The event stream records task IDs, failure classification, handoff sources, and interruption stages when present. Execution failures, verification failures, cancellation, timeout, and skipped work have distinct labels.

Integration availability is application policy, not an installation or authentication probe. Offline mocks are enabled. Codex CLI and OpenAI API are library adapters disabled in the Command Center. No live toggle exists and no provider request, CLI permission change, authentication check, or environment credential read occurs here.

## HTTP safeguards

The server binds only `127.0.0.1`. It requires its exact canonical Host header, rejects mismatched Origin and cross-site/same-site Fetch Metadata, and returns no CORS allowance. Mutation requests require the exact same origin and an application/json object with only the permitted keys. Bodies are bounded to 1 KiB; Node request/header timeouts limit stalled requests. A random per-process session token is delivered through same-origin `/api/session` and required in `x-thala-token` for the other API paths. Tokens remain in process/browser memory, never URLs, logs, browser storage, or files.

| Method and path | Permitted operation |
| --- | --- |
| GET `/api/session` | Current snapshot and ephemeral local session token |
| GET `/api/events` | Authenticated same-origin snapshot stream |
| POST `/api/runs` | Exactly `{ "workflow": "atlas-survey" }` or `verification-check` |
| POST `/api/runs/current/cancel` | Exactly `{}`; cancel the currently active run |

No query-string aliases or arbitrary instructions, arguments, executables, working directories, environment variables, model names, URLs, or filesystem paths are accepted. Build assets are preloaded from a trusted application directory and served from an exact map; request paths are never joined to filesystem paths. Other files and unknown routes are rejected. Errors use bounded static messages rather than stack traces or environment values.

Responses set restrictive CSP, same-origin resource policy, frame denial, nosniff, no-referrer, and no-store. Event streams are limited to eight clients. Each has a heartbeat timer, one bounded pending latest snapshot for backpressure, and listeners removed on close. Coalescing snapshots does not lose engine events in this fixed workflow because each snapshot includes the bounded event history. A slow client does not hold the engine open. Shutdown aborts the run and closes sockets and stream timers.

These controls address browser-origin mistakes, cross-site requests, and DNS rebinding. They are **not OS authentication or a sandbox**. Another program running as the local user can query the session endpoint and control these fixed mocks. Trusted source/build files and the local Node process must remain trusted. There is no HTTPS, account management, durable audit trail, background service installation, or rate-limiting framework; this is a deliberately constrained local development interface.

## Visual and accessibility decisions

The requested navy/ocean/gold/platinum/obsidian palette is paired with original SVG sigils and celestial geometry, quiet glass-like borders, system sans-serif text and serif headings. There are no third-party decorative assets or fonts. Agent states and handoffs carry text labels; color is supplementary. The page includes a skip link, semantic headings/landmarks, native buttons/select, keyboard focus rings, selected-state announcements, explicit errors, and a bounded keyboard-focusable event log. Reduced-motion CSS disables transitions and animation. The desktop constellation becomes vertical on narrow screens, with evidence and integration panels stacked below it.

Automated DOM checks and browser smoke tests do not establish full WCAG compliance. Screen-reader testing, forced-colors testing, and a broader browser/device matrix remain future work. The event log is deliberately not an assertive live region to avoid announcing every event; important workflow status changes and errors have status/alert semantics.

## Validation

Phase 2B was reviewed, strictly type checked, tested (145 passing), and exercised through all three offline demos before local checkpoint `226c021`. License and origin were confirmed; staged content and whitespace were reviewed. No push occurred.

Initial Phase 3A delivery validation on the same Windows/Node installation (the subsequent checkpoint review is recorded below):

| Check | Result |
| --- | --- |
| Separate lockfile install | `npm ci --prefix command-center --ignore-scripts` passed; 110 packages installed; Windows prebuilt esbuild worked without lifecycle scripts |
| Core strict type check and regression | Passed; 145 tests, zero failures/cancellations/skips |
| Server tests | 13 passed, including actual engine verification, execution/verification cancellation, six-second task expiry, request/origin/token/body validation, static file allowlisting, SSE client cap and repeated-run backpressure |
| Interface/client tests | 15 passed across two files, including real-snapshot rendering, fixed workflow controls, verification evidence/failure reasons, plain-text untrusted output, cancellation, disconnection, stream cleanup, malformed data, and frame bounds |
| Production build | Core, strict app/server type checks, Vite build, and server compilation passed |
| Existing demonstrations | `npm run demo`, `npm run demo:cli`, and `npm run demo:api` passed offline |
| Browser success | Three verified tasks, two handoffs, 13 actual engine events, exact expected/observed evidence; connection remained open after completion |
| Browser verification failure | Incorrect nonempty candidate rejected, expected/actual evidence displayed, third agent skipped, only one handoff |
| Browser cancellation | Actual `task.cancelled`, no downstream handoff, remaining agents skipped, execution stage/scope displayed, no invented verification report |
| Responsive and keyboard smoke | 390×844 viewport; content and available widths both 375 CSS pixels (no horizontal overflow); vertical constellation; Enter selects agents, Tab advances to the next agent, skip link focuses main |
| Reload and diagnostics | Reload recovered current server state; final browser error/warning log was empty; reduced-motion media rule confirmed in the loaded stylesheet |
| Diff/privacy review | Intended application/docs/scripts/ignore changes only; no engine source, root lockfile, license, CLI permission, or remote changes; whitespace check clean; no known credential/machine-home-path patterns found |

The browser smoke was driven through the computer-use browser against the actual production server, not mocked DOM statistics. The restricted execution environment's initial server was unreachable from the browser; the identical loopback-only server was run in the host environment for these checks. Browser testing exposed a legitimate snapshot-burst disconnect, corrected with a single pending latest snapshot and drain handling, then covered by a repeated-run stream regression. A build briefly overlapped the lockfile reinstall and failed on a missing Vite file; installation, build, type checking, and tests subsequently passed in sequence. No unresolved validation failure remains.

Frontend build size was approximately 239 kB JavaScript (74.5 kB gzip) and 17.5 kB CSS (4.6 kB gzip). These are build artifact sizes, not runtime memory or CPU benchmarks. Windows resource consumption was not profiled. No preference emulation or assistive-technology certification is claimed for the reduced-motion/source checks.

Screenshots of the actual final build (no synthesized data):

- [Desktop: verified survey and expanded evidence](screenshots/command-center-desktop.jpg)
- [Mobile: constellation and engine events](screenshots/command-center-mobile.jpg)
- [Mobile: full page](screenshots/command-center-mobile-full.jpg)
- [Verification failure: rejected candidate, evidence, and skipped agent](screenshots/command-center-verification-failure.jpg)

The initial Phase 3A delivery was a reviewable working-tree change. The subsequent connection review was validated and checkpointed locally as `a15291f`. No live model/provider call, CLI permission expansion, or GitHub push occurred.

## Remaining limits

This application supports fixed offline demonstrations only, one active run, three preconfigured agents, text-reference verification, bounded in-memory results, and manual reconnection. It does not offer workflow editing, custom task submission, agent creation, persistent memory, RAG, retries, distributed workers, background scheduling, live provider execution, or arbitrary tool execution. Exact text comparison is evidence for these fixtures only; it does not establish general scientific or factual correctness.

The original library's cancellation limits remain unchanged: cooperative cancellation bounds waiting but cannot forcibly terminate arbitrary synchronous JavaScript or undo external side effects. Windows subprocess termination covers only the direct child; POSIX process groups are best effort, descendants may escape, and process-tree containment is not complete. The Command Center never starts those integrations and does not expand their permissions.

Recommended next work is an accessibility review, additional browser/Windows-version coverage, and domain-specific deterministic verifiers. Any future live interface control needs a separately reviewed consent and credential boundary rather than merely exposing the existing adapter constructors.

## Phase 3A connection review

Connection readiness now requires the first valid event-stream snapshot, rather than merely a successful session fetch. The session/stream handshake has a five-second budget; a ready stream has a 45-second inactivity budget, refreshed by the server's 20-second heartbeats. Closing, aborting, malformed frames, rejected streams, and stalled requests clean up the client's timers and listeners. Complete frames are bounded individually so a coalesced response containing several valid frames does not falsely exceed the partial-frame limit.

Reconnect remains explicit. It obtains a fresh ephemeral token and subscribes to the current server snapshot; it does not replay workflow-start requests or cancel an existing run. A server restart loses the previous in-memory run and rotates the token. Opening a browser tab does not install or supervise a background server. Run `npm run center` in a terminal and keep that process running while using the page; tool-started development processes may end when their execution session ends. Existing tabs can therefore outlive their server and require starting the server again, then Reconnect. If the browser shows its own “site cannot be reached” page rather than the loaded application, start the server and reload the exact `http://127.0.0.1:4173` address first; there is no application Reconnect control on a browser-generated error page.

The reviewed Phase 3A checkpoint passed 145 core tests, 13 server tests, 19 interface/client tests, strict root/app/server/config type checks, production builds, and all three offline demos. Browser checks covered successful verified handoffs, actual server stop/disconnected controls, restart and manual reconnect with fresh empty state and no workflow replay, reload, verification failure/skipped work, and cancellation. Timer-based tests cover silent-stream expiry and handshake stalls without waiting 45 real seconds. No core source, provider permissions, or runtime dependencies changed during this review.

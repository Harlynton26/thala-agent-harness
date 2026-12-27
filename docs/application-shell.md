# Application shell

THALA uses ten local hash routes: `#/workflows`, `#/agents`, `#/agent-room`, `#/workspace`, `#/changes`, `#/git`, `#/preview`, `#/verification`, `#/logs`, and `#/settings`. Navigation selects a view rather than scrolling to a panel. Existing links such as `#git`, `#configuration`, and `#history` remain supported. Empty or unknown routes open Agent Room. Hash routes need no HTTP fallback or additional server routes, preserving the existing restricted static serving policy. No router or runtime dependency was added.

The header and navigation are outside the main scrolling grid region. Narrow screens use a horizontally scrollable navigation row with ordinary keyboard-focusable links. The active link has `aria-current="page"`. Changing routes focuses the named main region without scrolling the document, updates the page title, and restores that view's scroll offset. Browser back/forward uses the same view state. The skip link moves directly to content.

The application owns the engine subscription and all panel controllers for its entire lifetime. Only the selected view renders content. Workspace/file selections, expanded folders, preview viewport, configuration drafts, conversation filters, review notes, change proposals and Git reviews survive view changes. In-flight panel responses settle in their existing controller even while its view is absent. No navigation handler invokes start, cancel, configure, apply, commit or push. The persistent header exposes the existing explicit cancellation action during a run. Workflow launch controls are in Workflows, conversation and human boundaries in Agent Room, saved runs and actual engine events in Logs, and connection/configuration controls in Settings.

The controller/view extraction preserves existing connection generation checks, invalidation and approval checks. Navigation does not extend approval lifetime or make stale repository/file contents valid. Disconnect/reconnect can invalidate pending reviews exactly as before. Engine, server, filesystem and provider permissions are unchanged by this refactor.

## Validation

Run `npm test`, `npm run typecheck`, `npm --prefix command-center run build`, and `npm run center:test`. Native Git integration fixtures require an explicitly selected absolute `THALA_TEST_GIT` executable. On Windows, junction fixtures need host permissions; a restricted sandbox may reject fixture creation before the application is exercised. Use installed dependencies; no live providers are needed.

Interface regressions cover selected-view-only rendering, a single connection across active-run navigation, no duplicate workflow dispatch, browser back/forward and deep links, focus, separate scroll offsets, human-boundary notes, configuration drafts, conversation filters, workspace/file selection, pending Git and file-change approvals, responses arriving while their view is absent, and explicit recovery from connection failure. Existing security and engine regressions remain applicable.

Browser smoke checks use the disposable offline Git fixture (`node command-center/server-dist/fixtures/git-browser.js`) and real engine events. Screenshots are generated under ignored `artifacts/application-shell/`; they are validation artifacts, not fabricated execution data.

## Limits

View state and scroll offsets survive navigation in the mounted application, not a complete browser reload. Existing durable history and workspace selection recovery continue to handle restarts; unsaved drafts and checked approvals are not persisted by this layout refactor. A Preview iframe is rendered only in Preview, so leaving and returning recreates its browsing context; its application's internal form/scroll state is not retained. The selected approved origin, connection status and THALA viewport choice remain in the controller. Browsers continue to enforce embedding policies. Existing trusted-verifier, filesystem race and subprocess termination limitations are unchanged.

## Verified results

- Core regressions: 260 passed, no skips.
- Server regressions: 122 passed, no skips, using the installed native Git and Windows junction fixtures on the host with `--test-concurrency=1`.
- Interface regressions: 55 passed across six files, including nine new navigation/state cases.
- Strict core, interface and server type checks and production builds passed.
- Browser smoke checks passed at desktop, 320, 390 and 768 px: selected-view rendering, fixed navigation over long Git content, keyboard activation/focus, browser back navigation, active human-boundary execution without duplicate dispatch, preserved notes/file selection/pending staging review, and cancellation from Logs. Explicit disconnect/restart/reconnect retained the saved run and approved workspace; no workflow was started during recovery.

Initial overlapping validation runs hit test timeouts; the restricted sandbox also could not create a junction fixture. Sequential host server validation and isolated interface validation passed without changing assertions or execution deadlines. The final browser check used the existing local server after confirming its run had settled; it was restored at loopback port 4173. Temporary browser-fixture servers were stopped.

The generated [screenshot gallery](../artifacts/application-shell/index.html) contains all ten views plus a pending Git review and a mobile view. The [browser check record](../artifacts/application-shell/browser-checks.json) records observed outcomes. These ignored artifacts remain local. Core code, adapters, server security policies, original benchmark references, lockfiles, and provider permissions were not changed by this layout refactor. Existing uncommitted Git integration work was preserved; this refactor creates no commit or push.

All eight offline demonstrations passed using the final compiled artifacts: core, fixture CLI, fixture HTTP API, hardening, durable history, configuration, controlled changes, and isolated Git. The first Git demo rejected preparation with `Stale, disabled, detached, or unresolved repository`; a manual rerun in a fresh disposable fixture passed. The initial failure log and rerun log are retained under `artifacts/application-shell/`. Its specific transient cause was not established; no Git controls or deadlines were relaxed and no runtime retries were added.

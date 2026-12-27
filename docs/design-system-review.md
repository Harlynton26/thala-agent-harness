# Four-section interface and appearance review

## Preservation and boundaries

Checkpoint **c352323** preserves the reviewed five-section interface and its prior validation before these changes. The repository remains the reconciled Harlynton26/thala-agent-harness on reconcile-phase-1a. This refinement is uncommitted for owner review. No mockup attachment was available in this turn; the written design requirements supplied the reference. The permanent requirements are in [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md).

Core, server, providers, permissions, verification, approval contracts, storage and benchmark references are unchanged. No runtime dependency, live provider request, GitHub contact, external project edit or publication was introduced. Only disposable offline fixture source was applied through its existing explicit approval route.

## Decisions

Four text-only destinations replace five. Agent Registry now belongs to Agent Room, beside Conversation, Verification, Run History and Logs. Workspace retains Files, Changes, Git and Preview. Existing direct routes remain aliases, including #/agents. Active links use a fine horizontal underline and readable emphasis. Navigation has no icons, vertical selection strips, glowing tabs or decorative effects.

The original gold trident uses lighter line work and a restrained symmetrical form. The serif THALA wordmark and legible Thalassovian Technologies attribution form one connected lockup. There is no footer branding. Editable SVG masters remain in command-center/src/brand; the rendered mark follows the theme accent. Installed Georgia/Palatino and Segoe UI/Arial families avoid remote fonts. The obsolete raw-SVG import declaration was removed.

Styles are rebuilt around theme and typography tokens. Both palettes have independent control, notice, failure, success and diff colours. Body/navigation is 16px (mobile navigation 15px), secondary text 14px, code 14px, section headings 20px and page headings 28px. Measured body/page values matched 16px/28px in both themes. Selective serif headings are distinct from functional sans-serif content. Standard controls remain at least 44px tall; checkbox labels provide their larger interactive target.

Settings places Appearance first. System follows the OS colour-scheme query; Light selects Daylight and Dark selects Midnight Ocean. Only the enum is persisted under thala.appearance.v1 in browser localStorage. Invalid/unavailable reads use System; failed writes explicitly warn that the change is session-only. Media-query listeners are cleaned up. No credentials, project content or run state enter preference storage.

The header carries project context and necessary cancellation controls, rather than repeated connection/mode/status indicators. Selected run mode, status and duration appear in a contextual summary. Connection failures, pending approvals, failed verification and reconciliation retain prominent functional actions. Verification stays bound to the selected run; unrelated passing receipts remain excluded.

Conversation has a central reading area with optional Participants and Run details. Each panel collapses independently; desktop range controls resize widths from 180–360px in 20px steps and work by keyboard. Actual 340px/200px widths were measured in both themes. A maximum-width edge check then found that two 360px panels squeezed conversation to 175px at 1280px, despite no page overflow. Flexible panel tracks now preserve a 360px desktop reading area, clamping desired side widths when space is constrained; narrow layouts still stack. Panels and widths live above route rendering, preserving state across navigation; they are not promised across application restarts. At narrower widths panels stack and width controls are omitted because the viewport fixes width. Conversation uses the main vertical scroller. Raw lifecycle events remain in Logs. No conversation or reasoning is invented.

Recovered history revealed the active development proposal repeated in the generic proposal list. That duplicate is now omitted only from the general presentation while it is shown in the development review. Other proposals remain accessible. The record, exact digest, controller selection, approval methods and backend checks are preserved; no action is triggered by deduplication.

## Rendered and functional review

The primary matrix covers 48 combinations: four destinations, two themes and six widths. The secondary matrix adds 84: Agent Registry, Verification, Run History, Logs, Changes, Git and Preview, both themes at every requested width. Widths are 1920, 1440, 1280, 1024, 768 and 390px. All **132 cases** had document width equal to viewport width, main content width equal to its client width, and no horizontally clipped controls. This is targeted browser validation, not a complete assistive-technology or device audit.

Both themes were captured across all sections and contextual views, including mobile, resized panels, failed criteria, human review and disconnection. Screenshots were visually reviewed for hierarchy, consistency, typography, readability and unnecessary decoration. Files/Changes use actual source and differences. Preview showed the approved disposable application as Answer: 42. Embedded content retains its own theme and security policies.

The checked text-token pairs exceeded 4.5:1 contrast. The lowest checked accent-on-surface ratio was 4.78:1 in Daylight; secondary text on background was 5.2:1. Control boundaries were 3.64:1 or higher. These measurements do not establish blanket WCAG conformance for every state or embedded application.

Actual offline execution confirmed one start and one handoff for the successful development run. Source stayed 41 until exact file approval, then became 42. Independent functional verification required a separate approval and passed its fixed stdout/exit contract in 0.57s. File and functional checkboxes survived navigation and theme changes. A wrong plausible candidate failed, with its reason and reference visible and no unrelated passing receipt. A paused human boundary retained its note through navigation/theme changes; cancellation stopped continuation. Backend restarts recovered pending proposals and later history without replay. An actual connection failure showed the reconnect alert; appearance remained usable offline, and explicit same-origin reconnect recovered the selected run. Keyboard navigation, back/forward, panel resizing/collapse, local preference persistence after reload and System resolution were checked.

The local gallery and machine-readable records are under artifacts/design-system-review/. Screenshots capture different real workflow stages, not a fabricated simultaneous state. The earlier artifacts/design-review/ and original Git demo logs remain intact.

## Validation record and retained failures

**479 distinct regression tests passed across final runs:** 260 core, 148 server with native Git enabled and no skips, and 71 interface tests. Strict core/client/server checks and production builds passed. No assertion or timeout was relaxed.

The first parallel core run passed 259 and failed one existing native-deadline assertion while concurrent work was active. The unchanged core suite then passed all 260 with test concurrency set to one. The combined server/interface command passed all 148 server scenarios; its UI segment passed 70 and hit one existing five-second test timeout. A frozen, isolated interface run passed all 71. These failed logs are preserved beside the successful runs; the combined command is not reported as a passing command. Scheduling/load sensitivity remains a validation limitation rather than a claimed engine fix.

New preference tests initially exposed missing browser storage in this Node 26/Vitest environment. They now use an explicit Storage fixture for persistence and failures, while actual browser reload persistence was separately observed. Native localStorage experimental warnings from the test environment remain visible in logs; no provider credentials or persistence fields were added to silence them.

Reproduce with npm run typecheck, npm run center:build, node --test --test-concurrency=1 dist/test/*.test.js (after build), and npm run center:test with host-configured THALA_TEST_GIT for isolated native Git fixtures. For a quiet UI-only run, execute npx --no-install vitest run from command-center. Use existing installed dependencies; no live service is required.

## Unresolved boundaries

Original benchmark references are unchanged and were not rerun for this client-only phase. The retained original profile has 21 false acceptances, 3 false rejections and 24 operational constraint failures in 96 trials; its 27-trial durable profile is separate and has no classification/operational failures. The supplemental development adversary still demonstrates false acceptance by forged same-process stdout/exit receipts. A passing process contract does not establish arbitrary semantic correctness. Do not combine profiles or claim superiority.

Trusted host adapters/verifiers/observers, process isolation and operating-system filesystem races remain boundaries. Windows termination targets the direct child; POSIX groups are best effort. Cancellation cannot guarantee complete descendant termination, reverse side effects or force arbitrary synchronous code to stop. CLI permissions remain read-only, live Codex development remains disabled, live API connections remain scoped and disabled by default, and project-code execution remains separately approved. See [agent-assisted-development.md](agent-assisted-development.md).

The configuration editor remains validated JSON rather than a new wizard. Source viewing remains bounded plain UTF-8, not a full language IDE or live filesystem watcher. Range controls provide panel resizing; draggable border handles were not added. Long content scrolls in the main view; an embedded application owns its own scroll boundary. Host setup still requires trusted configuration and restart. No WaveLab work, push or publication has begun.

The final constrained layout passed another isolated 71-case interface run. Six maximum-panel edge cases at 1280/1440/1920px in both themes preserved at least 360px conversation width without internal control overlap. All 132 primary/secondary combinations were rechecked afterward. The final gallery contains 59 screenshots, including the corrected maximum-width examples. Temporary browser tabs and the disposable project were removed. The normal loopback application was restored with its existing history and host policies; live providers and project-code checks remain disabled by default.

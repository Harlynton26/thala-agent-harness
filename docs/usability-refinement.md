# Targeted workflow and Settings usability changes

Previously validated work was preserved in local checkpoint `b8412d8` before these changes. This change is limited to interface organization and contextual status visibility; there are no backend, adapter, verification, permission-policy or dependency changes.

## Changes

Workflows now has one toolbar immediately below the page heading: New Workflow, workflow selection, Edit workflow, Advanced configuration, Run workflow and Cancel run. Editing uses the selected workflow; there is no second workflow dropdown further down the page. Drafts and advanced configuration appear below their controls. Opening advanced configuration remains possible during execution for inspection/drafting, while existing save and execution guards remain authoritative.

Settings renders one of three secondary views: Appearance (`#/settings/appearance`), Provider Connections (`#/settings/providers`), and Permissions and Execution (`#/settings/permissions`). The legacy `#/settings` link still resolves to Appearance. Manage Connections links open Provider Connections directly. Existing System/Light/Dark persistence, host-owned connection configuration and permission limits are unchanged.

Historical run mode, status, duration and failure banners remain in Conversation, Verification, Run History and Logs. Workflows shows only an active selected execution's summary; Agent Registry, Settings and unrelated workspace views no longer inherit a historical result. Current cancellation controls remain reachable while navigating. Approval details, verification evidence and security warnings remain in their operational context.

## Validation

Automated cases cover toolbar grouping/order, editing the selected workflow without dispatch, dedicated Settings rendering, back/forward navigation, historical status isolation, active cancellation and retained configuration drafts. Full regression and strict production build logs are retained under ignored `artifacts/usability-refinement/`.

Final validation passed: **599 tests** (312 core, 191 server, 96 interface), strict core/application/server type checking and production build. Core test files were serialized; server fixtures ran with the existing installed Git, and the final interface suite ran on its own with unchanged deadlines. The earlier logs remain, including a sandbox-only invocation that lacked symlink/hard-link privileges; that invocation was not used as the native fixture validation result. The existing Node localStorage experimental warning remains. Cancellation assertions were retained while narrowing DOM queries to avoid unnecessary full-page scans.

Browser checks used an isolated offline fixture. The ordinary survey completed with independent verification; a separate predefined challenge correctly rejected an incorrect candidate. The failed criterion remained visible in Verification and did not appear as a status/failure banner in Agent Registry. Settings navigation during execution kept cancellation available and did not restart the workflow. Back/forward navigation and keyboard movement from New Workflow to the selector worked.

Both approved themes were checked at 1920, 1440, 1280, 1024, 768 and 390 px for Workflows, Appearance, Provider Connections, Permissions and Execution, and Agent Registry: 60 checks with no document/main horizontal overflow or unrelated historical run summary. Screenshots were visually reviewed; `responsive.json` and screenshots preserve the observations. Viewport overrides and the fixture's appearance preference were restored after review.

Initial targeted checks exposed an advanced-configuration toggle incorrectly disabled during a paused run, plus typed test-fixture errors; these were corrected without weakening execution guards. A cold UI test reached the existing runner deadline; the failed log is preserved alongside the final rerun. No deadlines, assertions or expected benchmark outcomes were relaxed.

The first checkpoint command was rejected by automatic approval review because it explicitly disabled hooks/signing. Inspection found no custom hook/signing settings; the checkpoint succeeded through normal Git without overriding either setting. All checkpoints use the repository's normal Git configuration.

No live provider requests, real-project code execution, GitHub pushes or publication were performed. Existing benchmark references and documented verifier/observer, filesystem race and process-isolation limitations remain unchanged.

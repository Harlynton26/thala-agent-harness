# Sea Glass and Obsidian correction

The full-green Deep Kelp dark theme was rejected. Its earlier implementation report and validation evidence remain historical records; this report and DESIGN-SYSTEM.md describe the current design.

## Changes

Sea Glass is the first-use default, even when the operating system prefers dark. Only its sidebar uses Deep Kelp #004B3A. Its background #E9F2F2, working surface #F6FAF9, primary text #06111C and secondary text #48665E match the approved direction.

Obsidian uses sidebar #080C11, background #0A0F16, working surfaces #151B23, primary text #E9F2F2 and secondary text #7A9BB0. Secondary surfaces and controls are neutral blue-black. No Obsidian background token is green: success receipts, diffs, primary buttons and the keyboard skip link also use neutral surfaces. Emerald foregrounds and control emphasis distinguish functional states. Branding remains #D4AF37 in both themes, in its existing arrangement. Amber/crimson variants remain reserved for warnings/errors.

The Light, Dark and System enum values and thala.appearance.v1 key remain compatible. Missing, invalid or inaccessible storage falls back to Light without saving an implicit choice. Explicit System continues to follow media changes; all explicit selections persist. Existing Dark users retain their choice and receive Obsidian. No preference migration overwrites their selection.

Only palette declarations, appearance fallback, matching help text, documentation and appearance regression tests changed. A stylesheet comparison confirms non-colour layout and typography declarations are unchanged. Backend, navigation, permissions, approvals, orchestration, history and benchmark fixtures are unchanged. Prior uncommitted work was retained; targeted pre-correction copies are in artifacts/obsidian-theme-review/before/.

## Validation

- 73/73 UI tests across nine files passed, including first-use Light on a dark device, no implicit write, persisted System, explicit overrides, invalid/unavailable storage, failed saves, listener cleanup and preserved shell state.
- Core and UI/server strict TypeScript checks and production build passed. The final CSS-only rebuild passed. One intermediate Vite command was launched from the wrong directory and failed to resolve the entry; its log is preserved as focus-build-attempt.txt. The correctly scoped build passed without source/config changes to accommodate it.
- 132 combinations: 11 current views, both themes, widths 1920/1440/1280/1024/768/390. No document/main horizontal overflow or visible controls outside the viewport was found. 44 desktop/mobile captures are in the gallery. Representative captures were visually reviewed.
- All 30 measured text/control contrast pairs passed their AA thresholds (4.5:1 normal text, 3:1 control borders). This is scoped contrast validation, not a complete accessibility audit.
- Fresh browser fixture used Light. Explicit Light/Dark survived reload; the owner's pre-existing Dark selection remained intact after restart and rendered Obsidian. Final rendered Obsidian background inspection found only transparent and neutral background colours, including the corrected keyboard link.
- The isolated offline Signal survey completed with independently verified handoffs in 3.41 seconds; its recorded messages/history survived navigation and reloads. No live providers or project-code checks were executed. The disposable fixture was stopped and removed.

Evidence: artifacts/obsidian-theme-review/ contains build/test logs, contrast.json, viewport-matrix.json, validation.json, theme-correction.diff and index.html. Earlier logs remain unchanged. The unchanged backend's preceding validation remains 260 core and 148 server tests passed; those suites were not repeated for this correction. Node's experimental localStorage warnings remain present in the UI runner; browser persistence and explicit Storage fixture tests passed.

## Boundaries and review

No screens were redesigned. No dependency, external project, permission, live integration, Git commit/push or publication was introduced. Existing benchmark failures and trusted-verifier, observer, process-tree and filesystem-race limitations remain unchanged; see the prior review and agent-assisted-development.md. The normal loopback interface is running with the corrected build. Stop here for owner review.

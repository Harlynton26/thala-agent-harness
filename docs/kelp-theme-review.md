# Deep Kelp / Sea Glass theme review

## Scope and preservation

This is a colour-only update to the existing four-destination shell. Deep Kelp and Sea Glass replace Midnight Ocean and Daylight. Geometry, typography, routes, panels, state ownership, execution controls, approvals and security policies are unchanged. No runtime dependencies were added. Core engine, server, benchmark references and lockfiles were not changed.

Prior uncommitted interface work remains intact. A pre-change copy of targeted files and the existing Git patch are retained under artifacts/kelp-theme-review/before/. The earlier validated local checkpoint remains c352323. Nothing was committed or pushed for this review.

## Colour decisions

Approved background, surface and text colours are used directly. Sea Glass keeps the approved dark green sidebar with pale lettering. Gold #D4AF37 identifies branding in both themes. Operational accents use emerald variants #34D399 in dark and #047857 in light so small active labels and primary controls remain readable. Warnings and errors use contrast-adjusted amber/crimson foregrounds on muted solid surfaces, with existing textual labels preserved. The permanent design system lists the approved semantic references and current tokens.

System/Light/Dark values and localStorage key thala.appearance.v1 remain unchanged. Browser theme-colour metadata follows the palette. No new storage is introduced. Existing reduced-motion and preference failure behaviour remain intact.

## Browser and contrast validation

An isolated disposable offline fixture completed Signal survey with independently verified handoffs in 2.55 seconds. Recorded messages and recovered verification remained visible across route navigation and full reloads. Live integrations remained disabled. No project code was executed.

All 11 existing views were checked in both themes at 1920, 1440, 1280, 1024, 768 and 390px: 132 combinations with no document/main horizontal overflow. Narrow viewport checks found no visible form controls outside the viewport. Screenshots cover every view in both themes at 1440, 1920 and 390px (66 captures). Representative desktop and mobile captures were inspected for colour hierarchy, contrast, navigation and readability. Existing layout and scroll behaviour were retained.

The 28 checked token pairs meet WCAG AA thresholds: ordinary text at least 4.5:1; input boundaries at least 3:1. The lowest tested ordinary-text pair is the light emerald accent on its background, 4.82:1. These checks are scoped token measurements, not a claim of a comprehensive accessibility audit. Disabled controls retain their existing opacity treatment. Embedded previews retain their own appearance and security policies.

Light and System selections survived reloads in the browser fixture; the owner's existing Dark selection remained selected after the normal loopback interface restarted with the new build. Automated tests cover OS preference changes, explicit overrides, invalid storage, failed writes and listener cleanup.

Evidence: artifacts/kelp-theme-review/index.html (gallery), viewport-matrix.json, contrast.json and theme-only.diff. Older validation artifacts remain unchanged.

## Validation results

Final validation: core 260/260; server 148/148 with native Git fixtures and no skips; isolated UI 71/71 (nine files, 40.89 seconds). Total 479 passing tests. Core strict type checking and the UI/server strict checks and production build passed. Git diff whitespace checks passed. The retained logs are in artifacts/kelp-theme-review/. The initial Vitest invocation ran from the repository root and missed the UI configuration; interface-tests.txt preserves the failed invocation. The correctly configured suite's first run passed 70/71 tests with one five-second appearance-test timeout during concurrent validation; interface-final.txt preserves it. The isolated rerun passed all 71 tests. Assertions and timeouts were not changed. Node emits experimental localStorage warnings; browser persistence and explicit Storage fixtures passed.

## Remaining limitations

This visual change does not resolve existing benchmark findings. The immutable original profile retains 21 false acceptances, three false rejections and 24 operational failures across 96 trials. The separate durable profile has 27 trials without classification/operational failures; it must not be pooled with the original. The supplemental development benchmark retains the forged-receipt false acceptance: successful process output cannot establish arbitrary project correctness. Trusted-verifier and observer boundaries remain.

Windows direct-child and POSIX best-effort termination limitations, incomplete process-tree isolation and filesystem race limitations remain documented. Theme checks introduce no provider calls, expanded permissions, external project writes, automatic Git actions or publication. Changes await owner review.

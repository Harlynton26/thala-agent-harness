# THALA design system

These are permanent product requirements for future THALA interface development. Changes must preserve orchestration, independent verification, host permissions, approval requirements, durable history and security boundaries.

## Character and exclusions

THALA is refined, specialized engineering software with an understated Atlantean identity. Design for information architecture, readability, visual consistency and functional usability. No generic dashboard templates.

- No purple-to-indigo gradients, aurora effects, radial glows, glassmorphism, neon accents or decorative shadows.
- No recursive card nesting, repetitive rounded containers or indiscriminate borders.
- No decorative emojis, unnecessary icons, filler text, redundant headings or invented metrics.
- No glowing status indicators, vertical selection strips or illuminated navigation tabs.
- No placeholder functionality, hallucinated references, unnecessary code comments or leftover builder artifacts.
- Use intentional spacing, typography, surface colours and visual hierarchy. A surface must identify a working area; a rule must explain a real boundary. Do not add decoration to occupy empty space.

## Identity

Sea Glass and Obsidian with Aurichalcum Gold are the approved identity. Deep Kelp is limited to the light theme sidebar. Use the original refined trident with a sophisticated serif THALA wordmark. Legible Thalassovian Technologies lettering belongs directly under the wordmark, never in a disconnected sidebar footer. Gold is selective branding. Emerald identifies active controls, links, focus and successful states; amber identifies warnings and crimson errors. Use contrast-adjusted variants, matte surfaces and text labels rather than illumination. Editable SVG masters live in command-center/src/brand/; Identity.tsx renders the same trident geometry with theme-aware colour and installed serif/sans fonts. Do not fetch fonts or proprietary assets.

## Information architecture

Four text-only primary destinations: Workflows, Agent Room, Workspace, Settings. Do not place icons beside primary navigation. Active navigation uses restrained typography and a fine horizontal underline, with aria-current; never a vertical strip, glowing tab or colour alone.

Agent Room contains Conversation, Agent Registry, Verification, Run History and Logs. Workspace contains Files, Changes, Git and Preview. Use contextual text navigation and real routes/history. Preserve legacy route aliases. A route change must not dispatch, restart, duplicate or approve work.

## Typography and controls

Reusable tokens and component styles belong in command-center/src/styles.css. Do not scatter theme-specific literals through components.

| Role | Size | Typeface |
| --- | --- | --- |
| Page heading | 28px (allowed 26–28px) | Georgia / Palatino serif |
| Section heading | 20px (allowed 18–20px) | Readable sans-serif |
| Body, functional navigation | 16px (mobile navigation 15px) | Segoe UI / Arial |
| Secondary text | 14px (brand attribution 13px) | Sans-serif |
| Source and technical records | 14px | Consolas / Courier New |

Serif is selective branding and major headings. Functional text remains sans-serif. Use a 4px spacing unit, commonly 8/12/16/24/32px. Standard controls have at least 44px height, visible keyboard focus and accessible contrast. Input borders identify controls; do not box every paragraph. Disabled controls remain understandable. Status and diff semantics require readable text or plus/minus markers, not colour alone.

## Appearance

| Token | Obsidian (Dark) | Sea Glass (Light, default) |
| --- | --- | --- |
| Background | #0A0F16 | #E9F2F2 |
| Working surface | #151B23 | #F6FAF9 |
| Deepest / secondary surface | #202A35 | #E0E8EC |
| Sidebar | #080C11 | #004B3A |
| Primary text | #E9F2F2 | #06111C |
| Secondary text | #7A9BB0 | #48665E |
| Accessible operational accent | #34D399 | #047857 |

Shared semantic references: Aurichalcum Gold #D4AF37 (branding), Kelp Emerald #10B981 (active/success), Amber Coral #F59E0B (warning), Crimson Urchin #EF4444 (error). Semantic references are not universally readable foregrounds. Use the theme-specific text/background pairs in styles.css: pale emerald/amber/crimson on neutral dark surfaces, deeper variants on light muted surfaces. Gold is displayed on the dark sidebar in both themes. Primary buttons have an explicit contrasting foreground. Preserve readable state labels and diff markers; colour alone never establishes state.

Obsidian uses no green backgrounds, including success and diff surfaces. Reserve emerald, amber and crimson (and readable variants) exclusively for functional states and controls. All colours are matte. No gradients, glow effects, glassmorphism, decorative icons or vertical selection strips. Preserve the browser's and embedded application's own security/appearance policies.

Settings offers System, Light and Dark. System follows prefers-color-scheme changes; Light selects Sea Glass, Dark selects Obsidian. Sea Glass is the first-use default, regardless of OS appearance. Honour an explicitly stored System selection. Store only the preference enum in browser localStorage (thala.appearance.v1). Missing, invalid or unavailable storage falls back to Light without persisting an implicit choice. A failed save must not falsely claim persistence. Clean up media-query listeners. Reduced motion follows the OS preference; add no decorative animations.

## Operational information

The global header communicates selected workspace context. Do not repeat connection, simulation or status indicators there. Identify offline simulation versus live execution inside the relevant selected run. Surface connection failures, pending approvals, verification failures and reconciliation needs prominently with direct contextual actions. Cancellation remains reachable while navigating. Never manufacture conversations, reasoning, references, durations, metrics or evidence. Unavailable data is unavailable, not zero or success.

Keep a failed run's criteria and evidence scoped to that run. Never show another run's passing receipt as its evidence. Agent reports and reviews do not establish completion; independent verification gates remain authoritative within their documented trust boundary.

## Working layouts

Workflows groups New Workflow, workflow selection, editing, advanced configuration and execution controls in one toolbar at the top. Settings has three route-based secondary views: Appearance, Provider Connections, and Permissions and Execution. Keep agent imports and connection links directed to the appropriate dedicated view.

Historical run mode, duration, results and verification banners belong in Conversation, Verification, Run History and Logs. Workflows may show the active selected execution in its own context; Agent Registry, Settings and unrelated workspace views must not inherit a historical run's status. Keep active cancellation reachable across navigation and preserve contextual approval/security warnings.

Conversation is the spacious central reading area. Participants and run details are independently collapsible and resizable on desktop with real keyboard-operable controls. Keep their state above route rendering. Reserve at least 360px for desktop conversation; panel width preferences must shrink when necessary rather than squeeze or overlap its controls. Narrow layouts stack the panels. Recorded human-readable messages and explicit handoffs are separate from raw Logs. Show run mode/status/duration once in its contextual run summary; identifiers and task progress belong in run details.

Files uses an explorer and readable source viewer; Changes shows actual file differences; Git preserves exact staged review and separate approvals; Preview uses available space and respects embedding policies. Avoid capped nested vertical scrolling. The main view is the vertical scroll owner; an embedded application may retain its own scroll boundary. At narrower widths, panels stack and width controls are omitted because width is constrained by the viewport; collapse controls remain available.

## Validation and review

Validate at 1920, 1440, 1280, 1024, 768 and 390px widths. Both themes must cover all four primary sections and important contextual views. Check clipping, horizontal overflow, comfortable controls, keyboard navigation, readable contrast, long paths/evidence and excessive nested scrolling. Check back/forward, active runs, pending approvals, disconnection/reconnection and recovered history. Screenshots must show actual recorded data and be reviewed visually.

Run regression tests, strict checks and production builds. Do not weaken assertions or safeguards to make a design pass. Preserve failed validation logs and explain follow-up results. Existing benchmark references are immutable; report unresolved trusted-verifier, forged-receipt, process isolation and filesystem-race limitations honestly. See agent-assisted-development.md and interface-design.md for the retained findings. No design change authorizes provider requests, project-code execution or GitHub pushes.

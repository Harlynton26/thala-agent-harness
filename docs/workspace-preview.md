# Workspace and Preview

Phase 4A was reviewed and checkpointed locally as `ce54c6a` after 308 tests, strict checks, builds and six offline demonstrations passed. Workspace and Preview extend only the local application. The orchestration engine and agent permissions remain unchanged, with no new runtime dependency.

## Host approval and setup

Run `npm run center`, then use the Workspace and Preview navigation links. Start your own development server separately. THALA never installs, starts or stops a development server and exposes no process-launch API.

The host-only, ignored `.state/local-access.json` file defines approved projects and exact per-workspace localhost origins. There is no browser API for editing this policy or approving arbitrary paths/ports. The owner explicitly approved `http://127.0.0.1:5173` for this local THALA workspace; that approval is recorded in the local file, not hard-coded as a universal grant. A fresh clone with no policy file offers only the THALA repository and **no** preview origin. Corrupt/oversized policy files fail startup instead of falling back to broader access.

Example policy (replace the absolute path with an approved project):

```json
{
  "workspaces": [
    { "id": "project", "name": "My project", "path": "C:/Projects/my-project" }
  ],
  "previews": [
    { "id": "project-dev", "name": "Development server", "workspaceId": "project", "origin": "http://127.0.0.1:5173" }
  ]
}
```

Future projects/ports can be approved with separate explicit entries, each bound to its `workspaceId`. Up to eight projects and eight preview entries are supported. Approval IDs must be unique. No wildcard, port scan, automatic discovery or all-localhost approval is supported. Restart THALA and reload the browser after changing the policy so the page's CSP is refreshed. Selection does not grant approval; the UI sends only catalog IDs. Never put credentials in this policy.

## Workspace

Choose an approved project and Connect workspace. The UI displays its absolute path and connection status, and lazily lists folders in a navigable hierarchy. Supported UTF-8 text/source files are rendered as plain text in a read-only `<pre>`, including HTML/SVG; they are never executed or interpreted as markup. This viewer has no editing, upload, download, terminal or agent-file-access endpoint. Subsequent [controlled change proposals](controlled-changes.md) use a separate explicit human approval boundary.

Boundary controls:

- Require an absolute local project directory; reject filesystem roots, the home directory, network/device paths and hidden roots/ancestors. Approval is independent of OS permission: it does not alter ACLs or grant agents access.
- Accept only relative forward-slash paths from the browser, with at most 32 components and 2,048 characters. Reject traversal segments, absolute paths, empty components, backslashes, percent encodings, colon/ADS syntax, reserved device names, controls and trailing dots/spaces.
- Check every path component with `lstat`; reject symbolic links and Windows junctions, even if they point back inside the project. Compare canonical real paths and root device/inode identity. A replaced root needs explicit reconnection, not silent trust of a new directory at the same spelling.
- Open only regular, singly-linked files. Reject hard-linked aliases. Where supported, use `O_NOFOLLOW` and nonblocking open. Recheck path, selection and file identity after reading, and reject observed replacement/modification. Close handles on every path.
- Bound reads to **64 KiB plus one overflow-detection byte**, never unbounded `readFile` on project content. Reject oversized, binary/NUL, invalid UTF-8 and unsupported formats. At most four workspace operations run concurrently.
- Bound each folder listing to 200 visible entries / 512 scanned entries and label truncation explicitly. No recursive whole-disk scan, watcher, indexing or RAG is added.

Hidden files/directories are omitted, including `.env*`, `.git`, `.ssh`, `.aws`, `.state`, editor configuration and local approval/history files. Known credential/key/token filenames, sensitive configuration such as `auth.json`, `appsettings*.json`, `config*.json/yaml/toml`, service-account files, compose files, certificates/keys, and generated directories such as `node_modules`, `dist`, `build`, `coverage` and `artifacts` are excluded. Lockfiles are omitted. Conservative rules can hide harmless files; there is no browser override.

Supported extensions include common TS/JS, JSON, Markdown/text, HTML/CSS/SVG/XML, Python, Rust, Go, Java, C/C++, SQL, shell, PowerShell, TOML and YAML files, subject to exclusions and bounds. Unsupported/oversized entries are not viewable. Known credential values/patterns are redacted using the existing history sanitizer before display; redaction is indicated. File contents are not persisted in execution history or sent to agents/providers. Unknown or encoded secrets cannot be classified perfectly: keep real credentials out of source and use the exclusion rules and host redactions.

Selection persists as an approval ID and root identity fingerprint in the existing durable store. On restart, the application validates the current approval and directory again. Revocation, deletion, replacement or corrupt selection records fail closed. The last viewed file is not automatically reopened. Switching/disconnecting a workspace clears its preview connection; reconnecting the same unchanged workspace preserves the selected preview. Normal file changes are snapshots, not live editor synchronization.

## Preview

Choose a server approved for the connected workspace, then Connect preview. The backend sends only a bounded `HEAD /` availability probe to that exact origin: no request credentials/cookies, no response body proxy, no redirects, 8 KiB response-header limit, 1.5-second absolute deadline and at most two concurrent probes. A timed-out/unavailable server can be checked again only by explicit user action. Refresh checks availability and reloads the iframe; it never starts a server or retries agent work.

Origins must be explicit `http://127.0.0.1:PORT`, `http://localhost:PORT`, or `http://[::1]:PORT` entries. Reject remote hosts, other loopback spellings, credentials, paths, queries, fragments, HTTPS, invalid ports and THALA's own listening port. `localhost` probes are pinned to IPv4 loopback without DNS; IPv6 uses the explicit `[::1]` form. Applications listening only on IPv6 should use that explicit approval. No general fetch/proxy endpoint accepts client URLs or paths. Cross-workspace preview IDs are rejected before any outbound request.

The browser loads the approved application **directly**, never through THALA's backend. Parent CSP `frame-src` contains only exact approved origins and excludes THALA's own port; approvals are not expanded when the UI connects. The iframe permits scripts and the application's own origin, but not top navigation, popup, form or download permissions. It is always cross-origin with THALA. No credentials/session token are placed in its URL or sent by the backend probe. Preview code cannot use THALA APIs through the frame: same-origin/Host/fetch-metadata/session checks remain intact, and there is no postMessage command bridge.

Availability is separate from rendering. Explicit framing refusal is displayed without embedding. Other CSP `frame-ancestors` policies are left to the browser; the application does not strip headers, spoof origins, proxy content or bypass CORS/certificate/security errors. HEAD and GET policies may differ, and browsers do not provide a reliable cross-origin render-success signal. Use **Open in Browser** (`noopener noreferrer`) if embedding is blocked. See [MDN iframe sandbox guidance](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe) and [CSP frame-src](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-src).

Desktop and Mobile controls change the iframe's CSS viewport (up to 1,024px and 390px respectively, constrained to available space). This is not device/UA/touch emulation. Preview selection persists, but availability resets to unchecked after an application restart: there is no automatic probe or resumed external request. Open in Browser is normal browser navigation and remains subject to the application's own behavior/security policies.

## Architecture and limitations

```mermaid
flowchart LR
  UI[Browser UI] -->|session + same-origin POST| API[Loopback server]
  API --> Access[LocalAccess]
  Policy[Host approval file] --> Access
  Access -->|bounded read-only handles| Project[Approved project]
  Access -->|HEAD only, exact approved origin| Dev[Separately started dev server]
  UI -->|direct sandboxed iframe| Dev
  Access -->|selection records only| History[Durable local history]
```

The new code lives under `command-center/server/local-access.ts` and `src/LocalAreas.tsx`; it is not imported by the orchestration engine. Local selection records use ordered durable revisions. HTTP routes accept only expected keys, authenticated header sessions and the same origin. No arbitrary filesystem or network request strings are interpreted as capabilities.

Portable Node path/identity checks reduce traversal/link mistakes and detect ordinary observed races; they are **not** an OS sandbox against a privileged local process swapping mounts, links or files at adversarial instants. Node's platform-specific filesystem behavior and permissions remain relevant; see [Node filesystem documentation](https://nodejs.org/docs/latest-v22.x/api/fs.html). Nonstandard reparse points, hostile mounts, hardening against fully concurrent local attackers, and a platform-native directory-handle security boundary are outside this phase. Existing Windows/POSIX agent termination and storage-flush limitations remain unchanged. Trusted project code, approved preview applications, host policy, adapters, verifiers and observers remain trust boundaries.

An approved preview application may make its own browser requests or side effects within its origin and permissions. THALA does not certify it or provide complete browser/network isolation. HTTPS, non-root preview paths, remote servers, binary viewers, editing, server launching, live providers and automatic retries are deliberately unsupported. Use one local application writer per history store; large histories/full path checks can be slow. There is no policy-editing wizard or automatic corruption repair.

## Validation

Run `npm run typecheck`, `npm test`, `npm run center:build`, and `npm run center:test`. Windows link fixtures require a normal host filesystem context: this session's managed sandbox denied creating junctions/hard links, so those tests were explicitly run on isolated host temporary directories without ACL/privilege changes. They are not silently skipped. POSIX execution remains a separate CI step.

Tests cover traversal/ADS/device spellings, sensitive/generated exclusions, actual junctions/hard links, replacement/restart/revoked roots, bounded reads and listings, malformed UTF-8, redaction, storage failures, localhost syntax, scoped approvals, redirects, blocked framing, unavailable/recovered fixtures, authenticated routes, and stale UI results. Browser tests use the manually invoked `server-dist/fixtures/local-browser.js` fixture with ephemeral ports and a separate temporary ledger; the actual owner-approved 5173 server is not launched or used by automation. Its fixture label is visible in screenshots.

Original benchmark sources and baseline artifacts remain unchanged. The new browsing features do not alter orchestration or enable agents to access project files; durable benchmark profiles remain separate from original references.

### Recorded results

Validated on Windows with Node v26.12.1:

- 362 tests passed: 260 engine, 67 application-server and 35 interface tests; no skipped tests.
- Strict engine/client/server type checking and production builds passed.
- All six offline demonstrations passed: engine, CLI fixture, API fixture, hardening, history and configuration.
- Browser smoke checks passed for source viewing, refresh, desktop/mobile preview, narrow layout, reconnection and workspace restoration after an application restart. No horizontal page overflow was observed at a 390px browser viewport.
- The original 96-trial benchmark retained 9 correct acceptances, 63 correct rejections, 21 false acceptances, 3 false rejections and 24 operational failures. Its nonzero exit is intentional evidence of unresolved baseline failures, not a passing benchmark. The separate durable profile retained 6 correct acceptances and 21 correct rejections with no false acceptances/rejections or operational failures across 27 trials. No benchmark references were changed.

Screenshots are generated artifacts under `artifacts/workspace-preview/`: `workspace.jpg`, `preview-desktop.jpg`, `preview-mobile.jpg` and `preview-narrow.jpg`. Preview screenshots show an explicitly labeled isolated HTTP fixture on ephemeral ports, not the owner's development server. The owner-approved port 5173 was neither started nor contacted during validation.

The reviewed changes contain no credentials or local approval file. Original benchmark fixtures/baselines, core code, provider permissions, license and package lockfiles are unchanged. Workspace/Preview was subsequently checkpointed locally as `c0b5449` (Phase 4B). Nothing was pushed or published. Node 22 and POSIX behavior were not exercised in this Windows session. See [controlled change proposals](controlled-changes.md) for the later separate approval-based editing capability.

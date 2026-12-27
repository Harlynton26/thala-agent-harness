# Agent Registry and first-use review

Review used an isolated disposable local project, offline echo agents and a locally hosted fixture preview. No provider calls, real remotes, file application, commits or pushes were performed. Existing OpenRouter development changes and benchmark references were preserved.

## Functional changes

Added a versioned definition library, basic agent/team/workflow drafting, bounded JSON import, explicit preview, immutable storage/export and separately reviewed activation. Draft form state survives navigation. Provider compatibility comes from actual host bindings. Registry now displays the active configuration rather than presenting a selected historical run as current configured agents. Workflows links directly to definition management.

## Observed browser results

- Created Architect and Reviewer definitions, a two-member team and a sequential plan/review workflow through visible controls. Import preview showed both host-supported offline connections and proposed criteria. Saving did not activate or execute anything.
- Reconstructed the application server against the same fixture history; the saved version recovered. Export displayed the complete original bundle as JSON. Separate criteria-reviewed activation changed the registry without starting a run.
- Started the offline workflow, then navigated to Agent Room. Actual `PLAN_READY` response and handoff preceded `REVIEW_READY`; the run was independently verified in approximately 1.5 seconds. The run was explicitly labeled offline simulation.
- Files displayed read-only source. Changes displayed an untrusted new-file diff and disabled application until exact-content human approval. That approval was left unchecked.
- Git displayed the fixture branch, commit, local bare remote and empty staged diff. Commit and push remain separately reviewed operations; neither was performed.
- Preview connected only to the fixture's approved origin and displayed HTTP 200 and its actual application. No server launching or proxying was introduced.
- Sea Glass and Obsidian rendered using existing styles; appearance was restored to Light. No CSS, navigation architecture or theme tokens were changed.

Screenshots are in `artifacts/definitions/`: `registry-seaglass.jpg`, `registry-obsidian.jpg`, `import-preview-seaglass.jpg`, `workflows.jpg`, `conversation.jpg`, `files.jpg`, `changes.jpg`, `git.jpg`, and `preview.jpg`.

## Remaining usability gaps

| Area | Finding / next useful improvement |
| --- | --- |
| Agent setup | Host connections cannot be installed or authorized in the registry. Settings names the host file/docs, but this remains a developer-managed step. |
| Workflow creation | Basic tasks and handoffs have forms; task replacement/reordering, deletion and numeric/schema criteria require JSON. No advanced workflow editor was added. |
| Team editing | Teams are portable grouping metadata; IDs are entered explicitly and the same ID updates membership. There is no team execution mode. |
| Library | Immutable versions require an explicit version increment. Limit is 32 versions, with no deletion/migration interface. |
| Conversation | Actual short responses/handoffs are readable and original prompts remain expandable. These offline fixture messages do not demonstrate live development quality. |
| Files/Changes | File application remains a separate approval. Structural/text verification cannot prove a novel application's functional correctness. |
| Git | Both Changes and Git expose inspection-related controls, which can confuse first use. Left intact to avoid an unrelated redesign. |
| Preview | User must start and host-approve a server. Embedding policy may block the frame even when availability succeeds. |
| Export | Embedded-browser download-event capture stalled twice despite tool timeouts. Complete JSON and the explicit blob link were confirmed, and offline UI/server round-trip tests cover export. Actual downloaded-file capture remains unconfirmed. |

Malformed nested JSON is kept editable rather than rendering unsafe form data; authoritative acceptance remains on the server. Browser review did not repeat every supported viewport or download/file-picker interaction; existing responsive/navigation regression coverage is retained, with no claim of exhaustive visual coverage.

## Security and unresolved boundaries

Imported proposed references are not trusted receipts. Host-owned acceptance criteria, executable project checks, file application, Git approvals and scoped live authorization remain separate controls. No existing benchmark outcome/reference was changed. Previously documented novel-project execution isolation and trusted observer/verifier limitations remain unresolved; a configured connection does not establish a safe project execution boundary. Operating-system filesystem races and complete process-tree isolation are not guaranteed.

Validation: **565 tests passed** (290 core, 187 server, 88 UI). Strict core/application/server type checking and production build passed. Both the configuration and standard offline demonstrations passed. Commands: `npm test`, `npm run center:build`, `npm run center:test` (with host Git fixture executable), `npm run demo:configuration`, and `npm run demo`.

Raw logs, screenshots, fixture record snapshots and `review.html` are retained under ignored `artifacts/definitions*`. Initial implementation/test diagnostics were preserved. One final targeted rerun used the repository root instead of the interface directory and found no tests; the corrected command is `npm exec -- vitest run src/Definitions.test.tsx` from `command-center`. Node emits an existing experimental localStorage warning under the UI test runner. This is not presented as a browser persistence failure.

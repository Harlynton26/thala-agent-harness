# Host-owned offline fixture connections

The WaveLab demonstration needs proposal responses larger than the deliberately small user-configured task-input field. It uses the existing adapter factory boundary rather than increasing configuration limits or embedding implementation source in a task input.

Programmatic `DevelopmentConnection` bindings can declare `mode: 'offline'` only with provider `offline-fixture`. Missing mode retains the previous live default. The ordinary JSON host loader does not accept this field or construct arbitrary factories. Agent/workflow configuration cannot choose a connection's execution mode, permissions, commands or credentials. Real API providers cannot be relabeled offline, and Codex development connections remain rejected.

Offline means the trusted host declares and supplies a scripted fixture; it is not an OS-level network sandbox for arbitrary factory code. The WaveLab factory performs bounded in-memory fixture lookup and deterministic proposal comparison, with no provider client or network request. Its response byte limit remains 64 KiB. No generation-token usage is measured, so usage is unavailable rather than zero.

Configured fixture runs still require a frozen development scope and explicit interface approval. Direct ordinary workflow starts cannot invoke the factory outside that grant. Request reservations, invocation caps, cancellation, deadlines, immutable source context, handoff verification, proposal approval and independent functional verification remain enforced. Invocation counts include configured offline factories; some existing form labels refer to live/API limits, but they do not indicate that these fixtures contact providers.

The WaveLab project, host reference policy, launch script, durable history and reports live outside this repository under the sibling `wavelab-offline-20261223-01` directory. THALA's visual assets, navigation, layout and style tokens are unchanged. The normal application's host policies and selected workspace were not replaced by the demo's isolated server instance.

The project report distinguishes its scripted Architect/Developer/Reviewer exchanges from live AI reasoning and documents why the exact-source observer is conservative rather than general semantic verification. No live provider connection or additional process/filesystem permission is enabled by this fixture support.

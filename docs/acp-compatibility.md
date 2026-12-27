# Agent Client Protocol compatibility review

No ACP adapter is implemented or advertised. THALA's provider-neutral model contract and its Agent Room are application interfaces, not ACP wire compatibility.

The official site currently labels v1 **Latest** and v2 **Preview**. A future implementation must choose and test an explicit version rather than mix similarly named operations from the two versions. ACP uses JSON-RPC request/response correlation and notifications; an existing CLI emitting JSON lines is not automatically ACP-compatible. See the [official v1 overview](https://agentclientprotocol.com/protocol/v1/overview) and [v2 migration guide](https://agentclientprotocol.com/protocol/v2/migration).

## Integration requirements

| Area | Requirement for a future THALA adapter | Current boundary |
|---|---|---|
| Initialization | Negotiate version, advertised authentication and capabilities before sessions. Missing capabilities must remain unsupported. Pin a schema version and test unknown/unsupported messages. | THALA connection capabilities are local host declarations, not negotiated ACP capabilities. |
| Transport | Implement bounded JSON-RPC framing/correlation over an explicitly approved transport; separate diagnostic stderr from protocol stdout and sanitize both. | Existing subprocess cancellation/limits are useful components, but no ACP request multiplexer exists. |
| Sessions | Map ACP session IDs to THALA room/run/task/attempt identity; map message/chunk updates into durable ordered entries. Respect optional session loading/resume and distinguish replay from new generation. | THALA local recovery never resumes an interrupted agent; room UUIDs are not ACP session IDs. |
| Authentication | Use only advertised, host-approved authentication flows; keep secrets outside browser configuration and event logs. Distinguish API, CLI and protocol authentication. | No authentication probe, login, installation or live call was performed for this review. |
| Permissions | Handle permission request lifecycles explicitly, including denial, cancellation and stale responses. No automatic approval. Never advertise filesystem/terminal capabilities that the host does not provide. | THALA pre-task continuation is not an ACP tool permission grant and cannot expand CLI permissions. |
| Cancellation | Correlate cancellation to the right session/turn; handle late updates without authorizing completion or another dispatch. Bound pending requests and clean up listeners. | Existing AbortSignal/deadline handling is retained; it is not process isolation. |
| Completion | Normalize only supported final content; keep agent-reported stop reasons/tool success separate from task verification. Save provenance and independently check references/evidence. | A protocol turn ending does not establish a THALA acceptance criterion. |
| Recovery/idempotency | Define safe handling for lost responses, pending permissions, replayed chunks and ambiguous external effects before enabling resume. Preserve logical operation reservations. | A durable THALA reservation does not make ACP or an external service exactly-once. |

Initialization/version/capability rules are documented in [v1 initialization](https://agentclientprotocol.com/protocol/v1/initialization). The [transport specification](https://agentclientprotocol.com/protocol/v1/transports) defines communication framing; future use must be verified against the chosen agent's actual supported transport and installed version. THALA would need a long-lived session transport, not a speculative mapping onto one-shot `generate()` calls.

Session creation/loading has its own capability and authentication prerequisites; history replay must preserve source identity and order rather than fabricate a fresh conversation. See [v1 session setup](https://agentclientprotocol.com/protocol/v1/session-setup). A browser reconnect to THALA currently replaces an authenticated snapshot; it does not send ACP resume requests or restart work.

ACP permission requests and tool status updates need a dedicated state machine and UI with host-approved options. Their semantics must not be approximated by treating THALA's Continue button as blanket approval. See [v1 tool calls and permission handling](https://agentclientprotocol.com/protocol/v1/tool-calls). Untrusted agent content remains data, and transport negotiation alone does not grant execution authority; see [official security considerations](https://agentclientprotocol.com/protocol/v1/security).

Before implementation: obtain owner authorization for a specific agent/transport; verify its documented and installed protocol support; pin schemas; design bounded session/update storage; add offline conformance fixtures for capability omission, stale permissions, malformed chunks, cancellation, reconnect replay and lost responses. No ACP support or compatibility certification is claimed by this phase. The v2 preview changes lifecycle/capability behavior, so supporting it would need separate explicit tests rather than assuming v1 behavior.

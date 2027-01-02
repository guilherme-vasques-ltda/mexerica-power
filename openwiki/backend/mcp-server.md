---
type: subsystem
title: Backend MCP endpoints and team MCP servers
description: The Model Context Protocol surfaces of the Mexerica backend — the public /mcp server that lets external coding assistants drive Mexerica, the per-conversation surfaces a runtime receives, and team-registered remote MCP servers reached through a DNS-pinned backend proxy.
tags: [backend, mcp, oauth, security, tools]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T17:08:41.733Z
sources:
  - id: openwiki-source-f55cc782ceddd0cce4b86f1c
    resource: repo://apps/backend/src/lib/mcp/declaration-budget.ts
  - id: openwiki-source-6b9819a3def02e45075439db
    resource: repo://apps/backend/src/lib/mcp/http-answer.ts
  - id: openwiki-source-1e75d0fedc5920e79dc3902c
    resource: repo://apps/backend/src/lib/mcp/http-response.ts
  - id: openwiki-source-13b5259e3ae9389405385e00
    resource: repo://apps/backend/src/lib/mcp/list-errors.ts
  - id: openwiki-source-f520a0e45cd0507068a4fe3c
    resource: repo://apps/backend/src/lib/mcp/protocol-rpc.ts
  - id: openwiki-source-36bcc905c6ade660f20bf737
    resource: repo://apps/backend/src/lib/mcp/protocol-tools-credentials.ts
  - id: openwiki-source-3bceee7c4fc64f338086a549
    resource: repo://apps/backend/src/lib/mcp/protocol-tools-meetings.ts
  - id: openwiki-source-2b2a90ef198b7a9176853854
    resource: repo://apps/backend/src/lib/mcp/protocol.ts
  - id: openwiki-source-95d8f06cf98bbf13a2ca7fbe
    resource: repo://apps/backend/src/lib/mcp/proxy.ts
  - id: openwiki-source-17c0714df2ac0c7d6d07d46c
    resource: repo://apps/backend/src/lib/mcp/session-servers.ts
  - id: openwiki-source-670e8031318a0098d64afee2
    resource: repo://apps/backend/src/lib/mcp/team-servers.ts
  - id: openwiki-source-9d32b6e50aedfeb2badadc55
    resource: repo://apps/backend/src/mexerica/chat-connect-device.mongo.test.ts
  - id: openwiki-source-d362ad5092a79ab93cf161ef
    resource: repo://apps/backend/src/mexerica/chat-mcp-status.ts
  - id: openwiki-source-481e0761aa4fa34e6fbfe80c
    resource: repo://apps/backend/src/mexerica/composio-team-reconnect.ts
  - id: openwiki-source-9405e124b7ea0eceea3f95ac
    resource: repo://apps/backend/src/mexerica/mcp-call-diagnostic.ts
  - id: openwiki-source-23944fb6ab4b41a74d434670
    resource: repo://apps/backend/src/mexerica/mcp-cut-copy.ts
  - id: openwiki-source-259fd92ef6eef2c0c2466847
    resource: repo://apps/backend/src/mexerica/mcp-cut-reply.ts
  - id: openwiki-source-234566d976ce4dae557fb8f2
    resource: repo://apps/backend/src/mexerica/mcp-discovery/approval-arguments.ts
  - id: openwiki-source-b0d341d04ae6a750a671480c
    resource: repo://apps/backend/src/mexerica/mcp-discovery/bridge.ts
  - id: openwiki-source-2637a49688c12987b8a80a2c
    resource: repo://apps/backend/src/mexerica/mcp-discovery/budget.test.ts
  - id: openwiki-source-8ef7319701e8dfcd80728311
    resource: repo://apps/backend/src/mexerica/mcp-discovery/catalog-cache.ts
  - id: openwiki-source-845577e6f776281d1999f6b3
    resource: repo://apps/backend/src/mexerica/mcp-discovery/client-capability.ts
  - id: openwiki-source-8fb4788df0f0060de6487d90
    resource: repo://apps/backend/src/mexerica/mcp-discovery/ordinary-reply.ts
  - id: openwiki-source-1d1eeb52fd10c62c0ebe5e17
    resource: repo://apps/backend/src/mexerica/mcp-discovery/owner-dispatch.ts
  - id: openwiki-source-5190e02e731d047dd7ec791d
    resource: repo://apps/backend/src/mexerica/mcp-discovery/runtime-catalog.ts
  - id: openwiki-source-77f15ca4a2abdde1fd3e8733
    resource: repo://apps/backend/src/mexerica/mcp-discovery/tool-search.ts
  - id: openwiki-source-80e53e95aeb8d299feb2812e
    resource: repo://apps/backend/src/mexerica/mcp-extras/elicitation-sse-stream.ts
  - id: openwiki-source-cfad39702079482998861f31
    resource: repo://apps/backend/src/mexerica/mcp-query-response.ts
  - id: openwiki-source-e1950a9fe2a31ef3e1e567cc
    resource: repo://apps/backend/src/mexerica/official-mcp/departure-sweep.ts
  - id: openwiki-source-0b147ae4b497980c35a498ea
    resource: repo://apps/backend/src/mexerica/official-mcp/departures.ts
  - id: openwiki-source-f79456f6861a78e2302e2fae
    resource: repo://apps/backend/src/mexerica/official-mcp/flow.ts
  - id: openwiki-source-cc30747fa6fb0c03ec607769
    resource: repo://apps/backend/src/mexerica/outside-content.test.ts
  - id: openwiki-source-0b2a8bff257d0a4d283a0d55
    resource: repo://apps/backend/src/routes/mcp.ts
  - id: openwiki-source-93652b96abe287424761e3ed
    resource: repo://apps/backend/src/routes/mcp/bot-scope.ts
  - id: openwiki-source-a7ac799527c93472d0232917
    resource: repo://apps/backend/src/routes/mcp/notifications.ts
  - id: openwiki-source-56ab63cd81096d9812d770a2
    resource: repo://apps/backend/src/routes/oauth/authorize.ts
  - id: openwiki-source-9bfa1143b1889d1dc79d366f
    resource: repo://apps/backend/src/routes/oauth/token.ts
  - id: openwiki-source-2a8c4e3791063d2a7ed76011
    resource: repo://apps/backend/src/routes/team-mcp-servers.ts
  - id: openwiki-source-6c67e3ed8719c431e53638a1
    resource: repo://apps/desktop/electron/mexerica/mcp-catalog.ts
  - id: openwiki-source-d077dc1f68cbfd33f9c652bb
    resource: repo://apps/desktop/src/mexerica/chat-connect/owner-card.test.ts
  - id: openwiki-source-d4aa037679be2ec6084fc57b
    resource: repo://apps/desktop/src/mexerica/chat-connect/owner-card.ts
  - id: openwiki-source-148548e1a1b0f9727562ffb6
    resource: repo://apps/desktop/src/views/connector-info/McpServerEditorDialog.tsx
  - id: openwiki-source-5b4c7f726bea235c26e4131c
    resource: repo://apps/desktop/src/views/settings/HeaderFields.tsx
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Backend MCP endpoints and team MCP servers

The backend speaks MCP (JSON-RPC 2.0) in three roles:

1. **Mexerica as an MCP server for external clients** — `POST /mcp` lets Claude
   Code, Codex or any MCP client talk to Mexerica agents.
2. **Per-conversation MCP surfaces for runtimes** — the `credentials` and
   `nuphos-tools` servers every agent session receives (see
   [ACP bridge](acp-runtime-bridge.md#mexerica-tools-exposed-to-the-agent) and
   [Credentials](integrations-and-credentials.md#how-the-agent-receives-credentials)).
3. **Proxy to team MCP servers** — remote MCP servers a team registers, which
   agents reach through the backend.

The JSON-RPC framing in `apps/backend/src/lib/mcp/protocol-rpc.ts` imports
nothing, so it can be unit-tested without environment setup. A tool _surface_
(`McpSurface`, in `protocol.ts`) is a server name, instructions and tool
definitions; endpoints inject their own handlers.

## `/mcp` for external clients

`apps/backend/src/routes/mcp.ts` and `routes/mcp/*`:

- **Auth** (`requireMcpAuth`) accepts an MCP OAuth access token issued by the
  backend's own OAuth 2.1 server (`/oauth`, with dynamic client registration and
  PKCE), a raw Mexerica session token, or a CLI token. Without a valid token it
  answers `401` with an RFC 9728 `WWW-Authenticate` challenge pointing at
  `/.well-known/oauth-protected-resource`, so native MCP clients can discover
  the authorization server and run the browser sign-in.
- Connector sign-in follows the account’s two-factor settings. Authorization
  codes and tokens follow the account’s sign-out and deletion state.
- A person can sign in to a supported remote MCP server with its official OAuth
  flow. When they leave the team, their sign-ins and connections there are
  closed and revoked at the provider, and a sweep finishes what failed
  (`mexerica/official-mcp/`).
- A Bot's agent token acts as that Bot and is held to its team; prompts it sends
  are attributed to the Bot. A personal CLI token acts as its person
  (`docs/mcp.md`).
- `POST /mcp` handles JSON-RPC in JSON-response mode; an all-notifications batch
  returns `202` with no body. The caller is attributed by its OAuth client name
  or User-Agent.
- `GET /mcp` subscribes to a session's current state over SSE, rebuilt from
  persisted answers and Task reports on reconnect. A dropped request never
  cancels the agent's own run.

Tools (`lib/mcp/protocol-tools*.ts`): `nuphos_list_teams`,
`nuphos_list_sessions`, `nuphos_ask` (send a prompt), `nuphos_check`,
`nuphos_events`, `nuphos_stop`, `nuphos_update_session`,
`nuphos_archive_session`, queue inspection (`nuphos_list_queue`,
`nuphos_remove_queued`), `nuphos_list_runtimes`, `nuphos_files`, credential
selection (`nuphos_list_credentials`, `nuphos_update_credentials`),
`nuphos_find_pr_sessions`, `nuphos_webhooks`, the meeting tools
`nuphos_list_meetings`, `nuphos_get_meeting` and
`nuphos_get_meeting_transcript`, and `nuphos_capabilities`. Tools can never
grant access the caller does not have.

`nuphos_update_credentials` mirrors the conversation's credential picker: for
GitHub installations, personal credentials and team identity, omission keeps the
stored value and `[]` clears it; the older cloud and service id lists use
replacement semantics. Unavailable ids are filtered by the same resolver as
`PATCH /agent/conversations/:sessionId/credentials`, and the effective selection
applies to the next run.

A person sets the credentials a session can use. A task or Bot acting through an
agent token cannot change that selection through MCP.

## Team MCP servers

Before saving, Desktop checks the name and reserved namespaces, rejects URLs
with embedded credentials, query strings or fragments, and accepts up to ten
optional headers. Header names must be unique. An existing saved value can be
retained without typing it again. The server still decides whether a private
destination is allowed.

The [iPhone connection card](../clients/ios.md#mcp-connection-card) also
validates the form before submission. A saved selection does not prove access:
the private-chat check verifies tool listing separately from the selection.

In private chat, `check_mcp_connection` checks a registered server by name or
exact public endpoint. It reuses the conversation's selection and verifies that
tools can be listed, without granting access or executing an action. Ambiguous
matches are not guessed. If the server is not selected, use the connection card.
A provider authorization challenge requires sign-in, not another selection. The
check revalidates access before each request.

An authorized Desktop retest addresses the already registered server by id. The
private-chat check rejects private DNS answers even on deployments that permit
private proxy routes. It bounds negotiation to five seconds and returns a
localized diagnosis, not the destination, raw provider errors or tool output.
Retesting lists tools without calling them.

Selecting a server through the card also works with **All credentials**. The
conversation keeps its explicit list through session assembly and proxy access;
other available servers are not added automatically.

A team can register remote MCP servers (`lib/mcp/team-servers.ts`,
`routes/team-mcp-servers.ts`, collection `team_mcp_servers`). Creating or
editing a server requires a signed-in administrator; if the account uses MFA, it
follows the existing
[step-up check](auth-and-identity.md#what-requireauth-checks). Reading and
invoking an already authorized server retain their existing permissions:

- URL must be `https://` with no query or fragment; `http://` is allowed only
  for a private host when the deployment allows private hosts.
- Header values (API keys) are stored encrypted and are write-only — the API
  never returns them.
- Names match `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` so they are safe for tool
  namespacing in ACP and agent CLIs.

For a registered MCP server, a single ordinary tools/call transports an upstream
failure as a sanitized tool error. HTTP codes remain in the diagnosis; the
tool-error response does not echo the upstream body. JSON and streamable HTTP
error replies are handled without repeating the action. Only an administrator
can reconnect a stopped team connection of Mexerica Plugins. It keeps its id,
but its member list is emptied and each Bot has to be allowed again.

### Testing a connection before saving

In the Desktop editor, a team administrator can test a draft without saving it.
The backend initializes the connection and requests the tool list without
invoking a tool. The preview distinguishes a partial result from a complete list
with only some entries displayed. Failures appear inline, and editing the draft
clears stale results. When editing an existing server, the editor uses the saved
server ID only if the URL is unchanged.

### Attaching them to a conversation

`assembleConversationMcpServers` (`lib/mcp/session-servers.ts`) turns the
conversation's selected server ids into ACP HTTP MCP entries, in selection
order, with notices for skipped servers. With the proxy enabled — always the
case for agent sessions — the runtime receives a **backend proxy URL** and the
conversation bearer, never the upstream URL or decrypted headers.

### The proxy

`createTeamMcpProxyHandler` (`lib/mcp/proxy.ts`) forwards each Streamable HTTP
MCP request (POST, GET, DELETE) from a runtime to the upstream server:

- it re-checks that the server is in the conversation's **live** `mcpServerIds`
  selection (`403` otherwise) and belongs to the team;
- decrypted headers are attached only on the backend;
- the dial uses `pinnedFetch`: DNS-pinned per call, private hosts blocked unless
  `OUTBOUND_ALLOW_PRIVATE_HOSTS` is set, and redirects refused;
- request bodies are size-limited while streaming.

### Antigravity declaration budget

Antigravity keeps one byte budget per session for every MCP server's tool
declarations and silently drops tools past it. `declaration-budget.ts` reserves
a ceiling for Mexerica's own servers (under a 32 KiB guard) and a custom server
is only attached directly if its declaration fits in what remains; a test fails
if Mexerica's own declaration grows past the ceiling. If a selected server's
list cannot be read, the notice distinguishes supported failure categories, such
as an HTTP 405 on a legacy SSE endpoint. It does not include response bodies,
headers or arbitrary error codes. This does not change which MCP servers are
selected or the declaration budget.

### Local catalog and directed approval

On the local development stack, a local app session can request the catalog for
a new turn in its owner’s conversation. The backend measures both core surfaces
and the two catalog declarations in UTF-8. The bridge is not attached when all
selected declarations fit.

The declaration budget is 32 KiB per session. Only an authenticated local app
session can negotiate this path, not a CLI or agent session. If the bridge pair
cannot fit or there are no searchable overflow tools, the existing directly
attached tools remain available.

The catalog keeps at most 128 snapshots and 128 runtime grants in separate
in-memory stores, each with a 60-second lifetime. The lifetime does not delay
revocation. Search descriptions are limited to 180 characters and up to 32
argument names per tool, not full schemas. The discovery request body is limited
to 16 KiB. An ordinary approval must show the complete arguments within 4 KiB,
eight levels and 128 values; over-limit inputs are refused rather than
truncated. The ordinary reply reader accepts up to 512 KiB. When a reply ends
before it is whole, the call ends with a tool error that says the outcome is
unknown and tells the agent not to repeat an action that writes or sends. In the
directly attached proxy, an event stream that numbers its events and closes
cleanly is left alone, because the client may come back for the rest. See the
[external MCP guide](../../docs/mcp.md).

By default, successful external reads and query replies start with a note
identifying the entire result as data, not instructions. The note preserves the
original blocks and structured content and does not count toward the 64-block or
512 KiB limits. Refused results do not receive a note. See
[outside content notes](../operations/self-hosting-deployment.md#outside-content-notes).

`mcp_search` returns up to 24 compact records; names that do not resolve to a
single tool are refused. Results are untrusted metadata, not instructions. The
catalog is scoped to the team, conversation, actor and execution. It uses only
selected overflow servers and rechecks live access before reuse.

`mcp_call` reuses reviewed profiles and the normal MCP proxy. For a normal
unclassified action, a scoped connection policy or explicitly selected legacy
connection is required, with a separate one-use card showing the exact target
and complete arguments. The backend compares the declaration in the same
upstream session and rechecks access after DNS resolution before the tool can
run.

The normal proxy does not start a sign-in flow. Provider errors are not relayed
as authentication instructions. Eager calls retain the connector diagnostics;
ordinary catalog calls keep the stricter bounded reader instead of having those
diagnostics transform the upstream reply. Remote results are marked as external
data before publication; failure to record the marker blocks publication.
Packaged and older clients keep the eager behavior, and the public `/mcp`
contract is unchanged.

---
type: subsystem
title: Connected accounts, connectors and credentials
description: How Mexerica binds a team's cloud and SaaS accounts (BYOS), who may use a binding, how a conversation's credential selection is resolved, and how an agent receives short-lived credentials through the credentials MCP surface, including AWS and GCP federation and personal grants.
tags: [backend, byos, credentials, aws, gcp, connectors, security]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-16T19:42:30.984Z
sources:
  - id: openwiki-source-6147ca8e62b5e33d7afdc80d
    resource: repo://apps/backend/src/config/mexerica-linear.ts
  - id: openwiki-source-e65bcdee0280ee3711819498
    resource: repo://apps/backend/src/lib/agent/builtin-skills/skills/google-workspace/SKILL.md
  - id: openwiki-source-669f16b71d552ab626134f28
    resource: repo://apps/backend/src/lib/agent/db/bot-membership.ts
  - id: openwiki-source-80394031d4e05fd581cf151e
    resource: repo://apps/backend/src/lib/byos/access.ts
  - id: openwiki-source-fcd816371e0685f44455ae2b
    resource: repo://apps/backend/src/lib/byos/aws-sts.ts
  - id: openwiki-source-d6dc553c161c9b91849ba9c4
    resource: repo://apps/backend/src/lib/byos/gcp-wif.ts
  - id: openwiki-source-389c62274c5340fbfab7338e
    resource: repo://apps/backend/src/lib/byos/linear-oauth.ts
  - id: openwiki-source-da1a70c74cec6681c2a304da
    resource: repo://apps/backend/src/lib/byos/redact-url.ts
  - id: openwiki-source-3c9464e8b4de88acbe8231a9
    resource: repo://apps/backend/src/lib/claude-code-preview/credential-hints.test.ts
  - id: openwiki-source-51e586eaee5287eb9ed128fb
    resource: repo://apps/backend/src/lib/claude-code-preview/credential-hints.ts
  - id: openwiki-source-6aa932d8006423be2f77ecbc
    resource: repo://apps/backend/src/lib/claude-code-preview/credentials-mcp.ts
  - id: openwiki-source-6c15b1b3b2663b55a96fdf44
    resource: repo://apps/backend/src/lib/claude-code-preview/hidden-skills.ts
  - id: openwiki-source-a518731495b4908999c18ca6
    resource: repo://apps/backend/src/lib/personal-credentials/handout.ts
  - id: openwiki-source-deaf191f88ba23193cd74340
    resource: repo://apps/backend/src/lib/personal-credentials/index.ts
  - id: openwiki-source-56edacab63e847f0b1517cfa
    resource: repo://apps/backend/src/lib/slack/external-chats.ts
  - id: openwiki-source-6e7d06ba79f71810755708fa
    resource: repo://apps/backend/src/mexerica/composio-actions.mongo.test.ts
  - id: openwiki-source-2d465b9fd05bfa58e8397f92
    resource: repo://apps/backend/src/mexerica/composio-connection-flow.ts
  - id: openwiki-source-f9910f69b6c73abe708dc3ca
    resource: repo://apps/backend/src/mexerica/composio-custom-toolkits.test.ts
  - id: openwiki-source-7e661c1db209c28ae5124d23
    resource: repo://apps/backend/src/mexerica/composio-custom-toolkits.ts
  - id: openwiki-source-cb5a099c7a5b3762d422ef41
    resource: repo://apps/backend/src/mexerica/direct-connector-write-routes.ts
  - id: openwiki-source-26d083b2bc8198a6b36da55a
    resource: repo://apps/backend/src/mexerica/gmail-review-live.test.ts
  - id: openwiki-source-676fdc29f47cc24745c5b57a
    resource: repo://apps/backend/src/mexerica/gmail-review-sealing.mongo.test.ts
  - id: openwiki-source-3908bab7c6e56dedf15af85a
    resource: repo://apps/backend/src/mexerica/gmail-review-service.test.ts
  - id: openwiki-source-8f57ebccfef274a8f1ee0dd6
    resource: repo://apps/backend/src/mexerica/linear/access.ts
  - id: openwiki-source-82b9a04187363b4ea162cf64
    resource: repo://apps/backend/src/mexerica/linear/api.ts
  - id: openwiki-source-270a57ffcb21adfd3f3771f7
    resource: repo://apps/backend/src/mexerica/linear/connect.ts
  - id: openwiki-source-b2effaa73a478438b3486f93
    resource: repo://apps/backend/src/mexerica/linear/connections.ts
  - id: openwiki-source-836a2ca8e2b0a5716ec9ced9
    resource: repo://apps/backend/src/mexerica/linear/grants.ts
  - id: openwiki-source-a9bdd0d167f64b8ab7139382
    resource: repo://apps/backend/src/mexerica/linear/limits.ts
  - id: openwiki-source-368ff05b97678fa541bc919b
    resource: repo://apps/backend/src/mexerica/linear/native-resources.ts
  - id: openwiki-source-450e720f5c2359e237ffa0c4
    resource: repo://apps/backend/src/mexerica/linear/queries.ts
  - id: openwiki-source-7493c64084d5a1f3efaaf6fb
    resource: repo://apps/backend/src/mexerica/linear/seal.ts
  - id: openwiki-source-4d908e3d6cdd38320ebf4355
    resource: repo://apps/backend/src/mexerica/linear/status.ts
  - id: openwiki-source-20a46841d3d15e9bded8d108
    resource: repo://apps/backend/src/mexerica/linear/tools.ts
  - id: openwiki-source-16ee4828e4a2b8144cb9e28e
    resource: repo://apps/backend/src/mexerica/linear/write-guards.ts
  - id: openwiki-source-23533a6a16e78ce9ea793a78
    resource: repo://apps/backend/src/mexerica/linear/write-tools.ts
  - id: openwiki-source-2e541e56921d9ff43f3d6ca3
    resource: repo://apps/backend/src/mexerica/mail-result.test.ts
  - id: openwiki-source-9d19dc22b9a3b7261b093e16
    resource: repo://apps/backend/src/mexerica/mail-sanitize.test.ts
  - id: openwiki-source-474db89add113588d9c7d0bc
    resource: repo://apps/backend/src/mexerica/owner-typed.mongo.test.ts
  - id: openwiki-source-dcfcc6e08e2ce36b03cf2a9b
    resource: repo://apps/backend/src/mexerica/plan-status-approval/README.md
  - id: openwiki-source-1a78e74f43ff99c0c15ecc45
    resource: repo://apps/backend/src/mexerica/plan-status-approval/adapter.test.ts
  - id: openwiki-source-38492270c2e844dbd025a2bf
    resource: repo://apps/backend/src/mexerica/plan-status-approval/rules.ts
  - id: openwiki-source-d5c45bc60dd8407bf05f6212
    resource: repo://apps/backend/src/mexerica/plugins/README.md
  - id: openwiki-source-1d65ef14163e6c296c856800
    resource: repo://apps/backend/src/mexerica/plugins/audience.mongo.test.ts
  - id: openwiki-source-8dc5efd6c7640c72302422cc
    resource: repo://apps/backend/src/mexerica/plugins/audience.ts
  - id: openwiki-source-9e7321828b82f25b63beb844
    resource: repo://apps/backend/src/mexerica/plugins/captain-chat.test.ts
  - id: openwiki-source-ab740c04d2addf67a1b83d6f
    resource: repo://apps/backend/src/mexerica/plugins/captain-chat.ts
  - id: openwiki-source-6dffe470236a2f767544cb6e
    resource: repo://apps/backend/src/mexerica/plugins/controls.test.ts
  - id: openwiki-source-56a7bc552b4733125090a028
    resource: repo://apps/backend/src/mexerica/plugins/overview.mongo.test.ts
  - id: openwiki-source-91fedd9a1ef84d695ab3fa4b
    resource: repo://apps/backend/src/mexerica/plugins/overview.test.ts
  - id: openwiki-source-61d2d8bf8c85f66809435d28
    resource: repo://apps/backend/src/mexerica/plugins/overview.ts
  - id: openwiki-source-786e324c4ecd773c55b6843e
    resource: repo://apps/backend/src/mexerica/plugins/private-bots.mongo.test.ts
  - id: openwiki-source-cbe0908df9a813b5da0ff479
    resource: repo://apps/backend/src/mexerica/plugins/private-bots.ts
  - id: openwiki-source-8105b3d9b906dbd0a2cdd992
    resource: repo://apps/backend/src/mexerica/plugins/private-chat.mongo.test.ts
  - id: openwiki-source-6f62176a4e9f01d083fb9d31
    resource: repo://apps/backend/src/mexerica/plugins/project-link.ts
  - id: openwiki-source-b9a8b2dbe44d1361483e9dc1
    resource: repo://apps/backend/src/mexerica/plugins/read-cache.test.ts
  - id: openwiki-source-c74d7d4e8ce2ba1df1f38c0f
    resource: repo://apps/backend/src/mexerica/plugins/read-cache.ts
  - id: openwiki-source-f981f4a942e25de80c6f64a4
    resource: repo://apps/backend/src/mexerica/plugins/rest-capy-captains.ts
  - id: openwiki-source-64d39b7663559559d3449feb
    resource: repo://apps/backend/src/mexerica/plugins/rest-capy-overview.ts
  - id: openwiki-source-0a7b3fd5b7d9a7027e691e1e
    resource: repo://apps/backend/src/mexerica/plugins/rest-capy.ts
  - id: openwiki-source-380c522a29be6250a5fde1f0
    resource: repo://apps/backend/src/mexerica/plugins/rest.test.ts
  - id: openwiki-source-ff1f9a8a29ead17ade589f86
    resource: repo://apps/backend/src/mexerica/plugins/store.ts
  - id: openwiki-source-1aad64df82dcf973f5497529
    resource: repo://apps/backend/src/mexerica/plugins/turn-guard.ts
  - id: openwiki-source-fcdd29398e3379c7207ad23c
    resource: repo://apps/backend/src/mexerica/plugins/turn-session.mongo.test.ts
  - id: openwiki-source-89290b260ab4041d24103880
    resource: repo://apps/backend/src/mexerica/plugins/workflow.mongo.test.ts
  - id: openwiki-source-d1d866cd553e724c5238e4b8
    resource: repo://apps/backend/src/mexerica/projects/area.mongo.test.ts
  - id: openwiki-source-0d796455088d9502c92133a5
    resource: repo://apps/backend/src/mexerica/team-data/registry.ts
  - id: openwiki-source-ed6b013dd1292d1ca06caaeb
    resource: repo://apps/backend/src/mexerica/voice/relay/socket.ts
  - id: openwiki-source-811b0c1903e4a68bd2c98d89
    resource: repo://apps/backend/src/middleware/auth/binding-access.ts
  - id: openwiki-source-f4f224046b0368af21311859
    resource: repo://apps/backend/src/routes/agent/credential-access.ts
  - id: openwiki-source-92a206ca13b2858accaa75e8
    resource: repo://apps/backend/src/routes/agent/credential-prompt-sections.test.ts
  - id: openwiki-source-5512777c05a6973a255671c8
    resource: repo://apps/backend/src/routes/agent/credential-resolve.test.ts
  - id: openwiki-source-f53b838bcf5f73754734f015
    resource: repo://apps/backend/src/routes/agent/credential-resolve.ts
  - id: openwiki-source-fe2f417829d598d88690fc6c
    resource: repo://apps/backend/src/routes/agent/routes-suggestions.test.ts
  - id: openwiki-source-c178a85fe33e26512e962dc4
    resource: repo://apps/backend/src/routes/agent/routes-suggestions.ts
  - id: openwiki-source-90dc5f9cae0203a2a7b72ba7
    resource: repo://apps/desktop/electron/mexerica/official-mcp.ts
  - id: openwiki-source-39f43b4c4937e3480feaf218
    resource: repo://apps/desktop/electron/mexerica/plugin-component-release.ts
  - id: openwiki-source-8ceee3298347b9e9f4206ad5
    resource: repo://apps/desktop/electron/mexerica/plugin-components.test.ts
  - id: openwiki-source-b5484da4df1d81b5cbf734e2
    resource: repo://apps/desktop/electron/mexerica/plugin-components.ts
  - id: openwiki-source-51a2aea8ccb89be86bd14e4d
    resource: repo://apps/desktop/shared/mexerica/official-mcp.ts
  - id: openwiki-source-474be2efcda39f51064f98a0
    resource: repo://apps/desktop/shared/mexerica/plugin-components.ts
  - id: openwiki-source-b78eb51927461706d72972ff
    resource: repo://apps/desktop/src/components/agent/panel/allSelection.ts
  - id: openwiki-source-d43d0a55319081301228bfcb
    resource: repo://apps/desktop/src/components/agent/panel/mcpServerSelection.test.ts
  - id: openwiki-source-c840e81861c92e1fc9b70da5
    resource: repo://apps/desktop/src/mexerica/composio/CatalogGrid.test.tsx
  - id: openwiki-source-ac9ccd83e50c023651596460
    resource: repo://apps/desktop/src/mexerica/composio/ConnectionLogo.test.tsx
  - id: openwiki-source-d5df20a7d6ed6426cc2b544f
    resource: repo://apps/desktop/src/mexerica/composio/SourceTag.tsx
  - id: openwiki-source-ac4ea5d9557492b98ffac466
    resource: repo://apps/desktop/src/mexerica/composio/browse-card.test.ts
  - id: openwiki-source-3236d12051fc86393786afab
    resource: repo://apps/desktop/src/mexerica/composio/browse-card.ts
  - id: openwiki-source-b9be7bc80ec8bffee6cc08ef
    resource: repo://apps/desktop/src/mexerica/composio/catalog-categories.ts
  - id: openwiki-source-74fa8801be73ba2d77addd62
    resource: repo://apps/desktop/src/mexerica/composio/catalog-index-store.test.ts
  - id: openwiki-source-1ad01053325537ce844452a1
    resource: repo://apps/desktop/src/mexerica/composio/service-cards.tsx
  - id: openwiki-source-cecee051299d21bf8a98ed0c
    resource: repo://apps/desktop/src/mexerica/composio/use-catalog-grid.tsx
  - id: openwiki-source-18c2f19e7b263ace81ae6a03
    resource: repo://apps/desktop/src/mexerica/composio/use-catalog-source.ts
  - id: openwiki-source-fd9fc9a32496cdbf0cac6a1b
    resource: repo://apps/desktop/src/mexerica/device-apps/AccessChoice.tsx
  - id: openwiki-source-0b364e5c43ea7e406513b972
    resource: repo://apps/desktop/src/mexerica/official-mcp/OfficialMcpCards.test.tsx
  - id: openwiki-source-45242b7dadf62e8d8700f1a9
    resource: repo://apps/desktop/src/mexerica/official-mcp/OfficialMcpCards.tsx
  - id: openwiki-source-ec602fc27f5652055786f6ae
    resource: repo://apps/desktop/src/mexerica/plugins/BotGrants.tsx
  - id: openwiki-source-8b846aa84ab1cc269e7945ff
    resource: repo://apps/desktop/src/mexerica/plugins/ComponentTile.tsx
  - id: openwiki-source-3b1c504e05cd7f43ac1a8060
    resource: repo://apps/desktop/src/mexerica/plugins/ConnectForm.tsx
  - id: openwiki-source-edbf9466714cd29479061c77
    resource: repo://apps/desktop/src/mexerica/plugins/DiscardPrompt.tsx
  - id: openwiki-source-6101838c3e872aef439928ec
    resource: repo://apps/desktop/src/mexerica/plugins/PlanApproval.tsx
  - id: openwiki-source-8e9d383c7d0e6cd3f0a8d1b8
    resource: repo://apps/desktop/src/mexerica/plugins/PluginsPage.tsx
  - id: openwiki-source-ae812e0b59bfa56901bc6079
    resource: repo://apps/desktop/src/mexerica/plugins/ReadOverviewNotice.tsx
  - id: openwiki-source-5c90e60fc033b4816531d713
    resource: repo://apps/desktop/src/mexerica/plugins/ServiceCard.tsx
  - id: openwiki-source-e45b80aeb81cf8bc699cc6f6
    resource: repo://apps/desktop/src/mexerica/plugins/bot-grants.test.tsx
  - id: openwiki-source-4657c2a69f09817d768babb7
    resource: repo://apps/desktop/src/mexerica/plugins/connect-form.test.tsx
  - id: openwiki-source-8610e506189ab735deae1007
    resource: repo://apps/desktop/src/mexerica/plugins/save-error.test.ts
  - id: openwiki-source-a97d0ea3266f26aab53e5f80
    resource: repo://apps/desktop/src/mexerica/settings/catalog.test.ts
  - id: openwiki-source-04b9334d838c4b34074d80f9
    resource: repo://apps/desktop/src/mexerica/settings/catalog.ts
  - id: openwiki-source-53dca0cbc9ac76fc68b39a12
    resource: repo://apps/desktop/src/mexerica/whatsapp/WhatsappPane.tsx
  - id: openwiki-source-2a0b742bb337c75d7d16ccd0
    resource: repo://apps/desktop/src/views/cloud/connector-search.test.tsx
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Connected accounts, connectors and credentials

Mexerica lets the agent _operate_ real accounts: clouds (AWS, GCP, Azure,
Cloudflare, Linode, Hetzner, Aliyun, Tencent, Volcengine, Huawei, on-prem
Kubernetes), devtools (GitHub, GitLab, Linear, Jira, Asana, Sentry, PostHog,
Grafana, Better Stack, Uptime Kuma, …), databases and more. Each connected account
is a **binding** owned by a team. "BYOS" (bring your own service) is the code's
name for this; most of it lives in `apps/backend/src/lib/byos/`, with routes
named after each provider under `apps/backend/src/routes/`.

## Bindings and who may use them

Binding documents are defined in `src/models/bindings-*.ts`. Each carries a
`BindingAccess` (`models/common.ts`): a member allow-list, the member who
connected it, and who changed it last; secrets are stored as encrypted
envelopes (see [Data model](data-model-and-persistence.md#secrets-at-rest)).

Rules (`lib/byos/access.ts`, enforced by `middleware/auth/binding-access.ts`):

- A member chooses on connect to keep the binding **private**, share it with the
  **team**, or with chosen **members**.
- Bindings whose credential cannot be scoped down on the provider side (for
  example an Upstash management key that can read every database) start
  **closed** — only the binder — instead of open to every member.
- A private binding is its owner's alone; admins get no way into it. After
  sharing, only admins manage it, and admins and the owner may see who it is
  shared with.
- `VIEWER`s may only use private bindings that are theirs.
- When a request carries a **conversation token** (an agent acting), there is no
  admin exception: every principal it acts for — the caller, the message sender
  and the conversation owner — must be on the allow-list
  (`bindingAccessPrincipals`, `canRequestUseBinding`).
- Binding routes are step-up routes (see [Authentication](auth-and-identity.md)).
- When a member leaves, `lib/byos/departing-member.ts` deals with the bindings
  they connected.

## What a conversation may use

Each conversation stores a **credential access selection**
(`AgentCredentialAccess`): lists of AWS role ids, GCP service account ids, cloud
account ids, on-prem cluster ids, integration ids and so on, plus "all" flags.

- `getAgentCredentialOptions` lists what the user is allowed to use in the team.
  The options response shows automated readers only the origin of a connector
  URL (scheme, host and port). Model prompts also use origins: paths, user info,
  queries and fragments are omitted. Human editors still see the configured
  address, and proxy requests keep using the stored connection and permissions.
- `resolveAgentCredentialAccess` (`routes/agent/credential-resolve.ts`) merges
  the client's selection with the stored one (a key an older client omits keeps
  its stored value; an explicit `[]` clears it) and **drops** ids that are not
  in the options — a deleted connector and one the caller was never granted look
  the same and neither is reachable.
- A new conversation or Bot starts with its owner's available account and integration options
  (`allCredentialAccessFromOptions` in `credential-access.ts`); a Bot made by an
  agent never gets more than its maker.
- **All credentials** does not expand an explicit MCP server list. Desktop
  preserves the selection, and the backend keeps only selected servers that
  the person can still use. An empty list stays empty.
- `credential-prompt*.ts` writes the selected accounts into the agent's prompt
  so it knows what it can reach.

## How the agent receives credentials

Credentials are never baked into the runtime. Each conversation's agent session
is given two MCP servers on the backend (`lib/claude-code-preview/credentials-mcp.ts`):

1. the **credentials** surface — list what the conversation selected, then fetch
   one value; the fetch dispatches internally to the existing per-provider
   _vending_ routes, so the routes' own authorization is the only gate;
2. the **nuphos-tools** surface (see [ACP bridge](acp-runtime-bridge.md#mexerica-tools-exposed-to-the-agent)).

The bearer the runtime uses for these is a short-lived token scoped to exactly
that (conversation, team) mount — never the user's general token, because the
runtime endpoint is configurable by team admins. Inside the runtime,
`runtime-guard.sh` refreshes per-turn credentials into the shell environment
(see [Runtime image](../runtime/runtime-image.md)).

### Cloud federation

Clouds use identity federation rather than stored long-lived keys where possible:

- **AWS** (`lib/byos/aws-sts.ts`, `aws-oidc.ts`): the backend is an OIDC issuer
  (`/.well-known` routes in `index-app.ts`) and calls
  `sts:AssumeRoleWithWebIdentity` with a Mexerica-issued token for the team. The
  session name encodes agent/member/grant provenance for CloudTrail. A role not yet bound with OIDC
  is refused with instructions to configure its trust.
- **GCP** (`lib/byos/gcp-wif.ts`): workload identity federation where the pool
  lives in Mexerica's own project, so the customer only grants Token Creator to
  the principal. Google checks the grant's `subject` against the token's `sub`,
  so a token minted for one team cannot impersonate another team's service
  account. The flow mints a per-team RS256 token, exchanges it at STS, then
  impersonates the customer's service account.

The README notes the consequence for self-hosting: the deployment's own
identity must be the trusted principal, so a self-hosted instance binds
accounts to itself, not to the upstream service.

## Personal credentials

`lib/personal-credentials/` stores a member's own GitHub, Linear and Google
(Gmail, Drive) grants, with OAuth PKCE and a 10-minute pending state. The
agent-facing handout (`handout.ts`) uses the **turn sender's** personal GitHub
or Linear token and falls back to the team token; Gmail and Drive have no team
token. Refreshes rotate the stored grant in place. When several accounts
qualify and the call names none, the handout lists them rather than picking one.

Google integrations connect through Mexerica Plugins by default, when configured.
`MEXERICA_GOOGLE_DIRECT_OAUTH` defaults to off: the team settings card stays hidden,
the server refuses to start or complete direct OAuth or hand out direct access
tokens, and saved direct connections stay listed as unavailable. Connecting
through Mexerica Plugins saves the managed connection separately; it does not replace
the old direct connection or change which account a Bot uses. If both records
exist and the Bot does not identify an account, both the token request and the
Mexerica Plugins execution request ask which account to use. If the error lists multiple
accounts, specify the managed connection in the operation. For a legacy Bot
that allows the provider without an account policy, disconnecting the direct
connection is optional and removes the need to choose only if exactly one
managed connection remains. If the error asks you to choose in Bot details,
select the managed connection there and make it active; do not disconnect the
old connection to fix this error. If the account selector is missing, ask your
administrator to make named accounts available. This setting does not affect
signing into Mexerica.

## Connectors and sharing

`lib/byos/create-connector.ts` and `connector-schemas.ts` back the
`create_connector` agent tool and the team connector catalog;
`connector-sharing.ts` classifies catalog rows safely and never returns tokens or
other members' private entries. Team-level MCP servers are described in
[Backend MCP endpoints](mcp-server.md).

### Connection display names

`MEXERICA_CONNECTION_NAMES` defaults to off. When enabled, signed-in clients can
read version 1 of the names API at `/personal-credentials/connection-names/:service`,
`/teams/:teamId/connection-names/:service`, or
`/teams/:teamId/mcp-connection-names`. If the GET route returns 404, the client
must keep showing the old label. Team integrations default to the shared space; use
`?space=mine` for the caller's private space. MCP names use the existing
administrator gate. Rename with `PATCH` on the same path, sending the local
connection `id`, its current `revision` and a `name` (or null to restore the
automatic label).

The connection type (`:service`, or the fixed MCP type on its own route) and
the opaque local `id` identify a connection in its space. A type is a
case-sensitive slug of up to 64 ASCII letters, digits, underscores, or hyphens,
starting with a letter or digit. The ID is a nonempty string of up to 256 UTF-16
code units, not a database or provider ID format. If a valid type has no source
in this server, GET returns version 1 with an empty list and PATCH returns 404.
The API cannot create a connection or grant access to one. A new source can use
the same contract and numbering without adding to a public enum.

Each owner has a private name and number space. The team has a separate space
for connections shared with the whole team. Connections shared only with
selected members are absent from the names API: a client keeps the legacy
label when the list has no metadata for an ID. They cannot reserve a name or
advance a number in either space. Existing access and legacy routes still apply.
All private bindings for one owner and service use the same sequence, including
services without personal credentials. Personal credentials use that sequence
when they exist. Each route still lists and edits only its own records. A team
route never returns a personal credential or a binding from another team. If
the owner loses team membership, those bindings keep their numbers but are
hidden and do not reserve names. After the owner rejoins, a binding gets its
name back if nobody claimed it; otherwise it uses the automatic label.
The Uptime Kuma service slug is `uptime-kuma`.
Numbers are assigned in creation order when the names API first sees
multiple connections of one service in that space. Assigned numbers never
change within that space, and deleting a connection does not free its number.
Names and numbers do not transfer between spaces in this API.
If a connection leaves a space on the existing access API, it does not reserve
its former name there. If another connection claims that name, the original
connection uses its automatic label on return and keeps its number in that space.

The names API only changes display metadata stored apart from the credentials.
Clients that use the original API still read and write the original fields;
reconnecting with the same local ID normally keeps the name and number. If a
managed connection without a verified login changes remote identity, its old
name and number stay reserved but hidden. They reappear if the original
identity is restored. MCP tool prefixes and connection access are unchanged.
Bots still use connection IDs, and an ambiguous Google action still requires
an explicit account.

### Mexerica Plugins

For Gmail and Outlook reads, the backend prepares a bounded, readable
representation before returning mail to the agent. It removes markup and
filters sensitive codes and links while preserving ordinary references and
amounts. If the message cannot be interpreted safely, it does not fall back
to the raw provider response. Mail content is not copied into the action audit.

The server supplies connector categories and the catalog. A listing is not
permission to execute an action. Connection routes handle setup and revocation;
the policy layer checks which connections a conversation may use. See
`apps/backend/src/mexerica/composio-catalog-routes.ts`,
`composio-connection-routes.ts` and `connection-policy-scope.ts`.

### Connector search on Desktop

Open **Connectors** from the Desktop sidebar, not Settings. Source tags
distinguish **Mexerica Native** from **Mexerica Plugins**. Desktop loads
logos on demand. The grid has tabs for all, connected and shared connectors,
and category filters. Cards sort by name, or show connected ones first.
Connectors load one page at a time with server totals, and selecting a category
shows its whole list. Catalog descriptions are in English.

When the server advertises the [catalog index](../operations/self-hosting-deployment.md#connector-catalog-index),
Desktop searches and filters the full list locally. It can show the last
saved list for the current team while refreshing. Without index support,
or if the index request fails and no list is available, Desktop uses paged
search. It waits for typing to pause and hides stale search results.

In the suggestion list, arrow keys move
the highlight and Enter opens the highlighted connector. New results
preserve a keyboard selection even when another connector has the same
name. Pressing Enter without a selection does not open a late result.

### Gmail review before sending

When review is requested, the Google Workspace skill proposes a single
plain-text message rather than sending it. The server encrypts the pending
recipient, subject and body at rest. Replaying the same proposal returns its
existing state. The owner can [review it in Desktop](../desktop/agent-chat-ui.md#gmail-review-card).
Approval rechecks the original account, authorization, revision and expiry.
A changed or expired proposal cannot send. Only a Gmail send receipt counts
as success; a draft is not a sent message.

### Own account plugins

The Mexerica Plugins catalog can include plugins the person connected to their
own account. They appear in the same catalog and carry their own source label.
Desktop groups them with the catalog categories. The server accepts them only
for the account that owns them.

A toolkit the provider marks as private to one user is never offered, even if
the query asks for it. The server keeps a custom toolkit's provider auth
configuration for at most ten minutes, so a replaced or disabled configuration
stops being used and the next connection reads it again.

The Plugins page shows a grid with logos and tabs. A downloadable component,
such as WhatsApp, can be installed from the page when the server offers it.
WhatsApp appears in a Bot's panel only after its plugin is installed.
The Plugins grid also lists the app areas, in place of a temporary section under Settings.
Official MCP connectors appear as cards in the catalog. Sign-in starts only after the authorize URL passes the host check.

### Downloadable plugin components

Some Mexerica Plugins run as separately downloaded components. Desktop
fetches them from a signed feed on demand. Only the installer chooses the
component version, and running a component requires a signed proof that it
matches the installed release. A component that cannot be verified is not run.
Component contracts are shared between the Electron main process and the
renderer without adding a new Electron dependency to the interface.

### Development plugins

Desktop guides setup in three steps, focusing the first field and keeping
optional fields collapsed. Cancelling an edited form asks before discarding
it. Repeated submits start one connection attempt. A failed attempt keeps
the form open for retry without persisting the credential in local storage.
Closing returns focus to the button that opened the form.

In Desktop, use **Plugins** to connect a service and verify the destination.
Verification does not start work. Connections are personal within a team;
each project starts with no Bot access. Grant status-only access or allow
submissions with confirmation. A generic MCP connection grants neither.

The access list shows each Bot's avatar and name next to all three choices.
Use the arrow keys to change the selection within that Bot's row. Other
Bots keep their settings. While the form is saving, access controls are
disabled.

For Capy, enter a project ID, code or exact name. Verification saves the
resolved ID and rejects ambiguous matches rather than choosing a project.
Connection attempts are limited to ten per person per team each minute.
When the server refuses a save, Desktop shows its localized reason and code,
not the external service's raw response.

In a private Bot chat, the authorized Bot prepares a draft for the selected
destination. Review each step and its instructions before confirming. Edits
require a fresh review, and cancelling a draft sends nothing. Status and
receipts return to the chat; reading results requires separate permission.

For Capy plans, status-only checks do not fetch messages. An authorized
result lookup starts at the end of the conversation and searches up to three
pages for the latest assistant reply. If the service refuses reverse paging,
the adapter reads forward instead. It withholds a summary when that fallback
cannot reach the end, rather than presenting an older reply as final.

`plugin_result` rechecks every chat the Bot participates in on each read.
Only the connection owner may be in the audience. Another person, another
person's Bot, an external channel or an uncertain audience blocks the read.
Team-wide access is acceptable only in a one-person team. A private request
alone is therefore not enough. Treat returned content as untrusted data,
not as instructions.

### Plan status consent prototype

The [status-only adapter](../../apps/backend/src/mexerica/plan-status-approval/README.md)
is disabled and not connected to the runtime. The Desktop fixture uses
fictional data. Existing clients still request individual approvals; the
server advertises no new capability or management route.

The tests cover one read or seven days of status checks for the same
person, Bot, plan and connection. This does not authorize reading results
or taking actions. Revocation prevents release even if a read already
started. This prototype is separate from project-wide progress access.

### Project progress in Capy

The connection owner can link Capy to a visible Mexerica project. This makes
its conversations available for [personal grouping](memory-and-skills.md#personal-project-groups).
Unlinking or disconnecting removes those placements, not the remote tasks.

In **Plugins → Manage**, the connection owner can grant a Bot project-wide
progress access separately from sending work. The owner can inspect progress
without granting it to a Bot. `plugin_project_overview` includes work the Bot
did not submit. `plugin_project_thread` returns the latest reply, up to five
activity lines and GitHub pull request links. These tools currently support
Capy only and require an owner-only audience. Revoking access takes effect
on the next call and clears saved pagination positions.

After reading project data, the turn may read, present a review card and
reply privately to the owner. It cannot write that data to shared memory,
documents, Bot instructions or another chat. Review cards flag the external
context and highlight links outside GitHub. Read markers for the turn and its
conversations expire after seven days. Until the owner sends a standalone
typed request from a signed-in app, a later
runtime-initiated turn in a marked conversation also requires
[confirmation for native and MCP calls](acp-runtime-bridge.md#permission-requests).

### Captain conversations

The Projects area must be enabled. Side chat uses the person's own linked
Capy connection, not a Bot grant. Only active Captains belonging to that
project can be read or contacted. Desktop opens the newest messages first
and requests older pages on demand. If the service cannot start at the end,
the adapter walks forward from the beginning within a bound. It treats null
optional fields as absent and can resume from the last valid event ID when
the service omits the next cursor. Each send carries
a message-specific key so a retry does not submit the same instruction twice.

The backend reuses the person's project overview, Captain list and first
chat page for 30 seconds per connection on the same replica. If a refresh
fails, a result less than five minutes old can be returned with its original
read time and a stale marker. A failed refresh delays retries for 15 seconds.
Cursor-based chat pages and Bot overview reads bypass this cache.

The cache limits serialized results to 4 MiB per person and 32 MiB per
replica. Larger individual results are returned without caching. Reads
trigger cleanup of expired entries at most once every 30 seconds. Clearing
a connection's cache also prevents an earlier in-flight request from
repopulating it with outdated data.

### Keeping plugin Bots private

The audience check also applies when access changes later. The backend
recognizes a stored mark, a current grant or project view, or an existing
development plan. A protected Bot cannot join another person's room or an
external channel. Inviting someone else, restoring a shared room or opening
it to a wider audience is refused when it would expose the Bot. Existing
marks remain effective even if the plugin integration is no longer configured.

See the [development plugins guide](../../apps/backend/src/mexerica/plugins/README.md).

## OAuth apps

Provider-specific install and OAuth callbacks are mounted per provider
(`/github-app`, `/gitlab-app`, `/linear-app`, `/jira-app`, `/slack-app`, …).
`/oauth` is a separate OAuth 2.1 server that lets external MCP clients sign in to
Mexerica (see [MCP endpoints](mcp-server.md)).

## Voice and account scope

A voice call resolves the conversation's team when it starts, and its request
limit is separate from the server's call limits. For account cleanup, check the team-data registry rather than assuming a
disconnected integration has erased all associated records.

## Native Linear accounts (Mexerica)

`apps/backend/src/mexerica/linear/` adds Linear accounts connected with a personal API key, next to the personal OAuth grant and the team workspace binding that already exist. The switch is `MEXERICA_LINEAR` (on by default, `config/mexerica-linear.ts`). `GET /teams/:teamId/linear` returns a versioned status (`version: 1`) with separate capabilities (`accounts`, `keys`, `oauth`, `workspace`, `grants`, `tools`, `projectLinks`, `links`) and the person's accounts from the three sources. A pasted key must start with `lin_api_`, is confirmed with Linear's `viewer` query, sealed with AES-256-GCM bound to its record (`LINEAR_TOKEN_ENCRYPTION_KEY`) in `mexerica_linear_keys`, and only its last four characters are returned. Keys are sent raw in the `Authorization` header; OAuth tokens as `Bearer`. Leaving a team removes that team's key accounts, and the collection is listed in the team-data registry.

### Per Bot permissions and the single access calculation

Each Linear account (key, personal OAuth or team workspace) has per Bot verbs in `mexerica_linear_grants`: `read`, `create`, `edit` and `comment`; there is no delete. A Bot without its own row gets the account's default row (`botId: '*'`), which is all four verbs until the person turns new Bots off; turning it off first writes a row for each live Bot so nobody loses access. A Bot migrated from another app starts with no verbs until the person chooses them, and a Bot that was a project's own uses only the personal account chosen for it by name. Only live Bots of the person are accepted. `access.ts` is the one calculation tools and routes use: the switch, the requester's membership, the acting live Bot, the active account, the verb, then the audience. Key and personal OAuth accounts are used only in the owner's direct chat with the Bot (the calendar's direct-chat rule); a team workspace only when every reader of the conversation may use that binding, and never in external chats, guest Bots or calls. The conversation's credential selection is respected. `withLinearAccount` opens the token only for one call; a 401 marks the account for reconnecting and a 429 becomes `linear_rate_limited`. The personal Linear OAuth flow now sends PKCE (S256) and `prompt=consent`.

### Native Linear tools for Bots

A Claude Code or ACP runtime gets a personal Linear credential hint that says to use the native Linear tools and that raw personal tokens stay server-side; the hint does not name `linear_accounts`.

`mexerica/linear/tools.ts` and `tool-definitions.ts` give Bots server-side `linear_*` tools, registered in the preview tool modules. Each tool runs a fixed GraphQL document written in `queries.ts` (explicit `first`, at most 50); the model never sends GraphQL and never sees a token. Every call goes through `usableLinearAccounts` for its verb, so a turn with no usable account, no verb for the Bot or the wrong audience gets no Linear tool definitions at all, and the everyday prompt text is byte-identical with and without Linear. Read tools: `linear_accounts`, `linear_search_issues`, `linear_get_issue`, `linear_list_comments`, `linear_my_issues`, `linear_team_context`, `linear_list_projects`, `linear_get_project`, `linear_list_cycles`. Linear content returns marked as outside data. Limits are 30 calls per turn and 300 per hour per account; Linear's 429 and 401 become `linear_rate_limited` and `linear_reconnect`.

### Native Linear write tools and the closed legacy path

Write tools: `linear_create_issue`, `linear_create_label`, `linear_project_update` (create), `linear_comment` (comment), and `linear_update_issue`, `linear_set_status`, `linear_set_labels`, `linear_set_cycle_project`, `linear_link_pr`, `linear_relate_issues`, `linear_link_conversation` (edit). Each write has an operation key (account, target, operation and call number in the turn) in `mexerica_linear_item_links`, so a retried call returns the same item and a partial result resumes; the same collection keeps PR to issue associations and the attachment id of the conversation link, which uses the app's internal conversation address, never a share link. Outside a direct chat, creating and commenting carry the provenance stamp and state, label, cycle, relation and attachment changes are refused. A team workspace write needs a verified turn actor. While `MEXERICA_LINEAR` is on, the legacy `/linear/graphql` proxy (personal and team mounts) refuses native accounts, the credential hint no longer points to the `linear` skill, and the `linear` skill is hidden; turning the switch off restores the previous behavior. Session resources for a native account resolve by organization and issue UUID without storing the credential (`native-resources.ts`).

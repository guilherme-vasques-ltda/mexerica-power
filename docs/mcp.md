<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# External MCP tools

The conversation runtime uses a separate, conversation-scoped MCP proxy. On the
local development stack, the Linux Desktop development client can search tools
from selected servers that exceed the 32 KiB declaration budget. A normal
remote tool uses its existing connection policy and an individual approval
showing the actual target and arguments. An unclassified action is refused
when its connection only allows selected effects. Legacy access requires an
explicit server selection in that conversation and approval of the exact call.

The catalog does not add destinations or grant connector access. Results from
normal remote MCP calls are marked as external data before reaching the agent.
Packaged and older clients keep the existing behavior, and the public `/mcp`
contract is unchanged.

Connect an MCP client to `POST /mcp` using an authenticated session, an MCP OAuth
token or a CLI token that is not bound to a Bot. A personal CLI token acts as
its person. A team agent token (created with `POST /auth/cli-tokens` without a
Bot) reaches only its team and attributes its MCP prompts to the agent.

A token bound to one Bot (`nuphos bots NAME --token`) can only read and post in
that Bot's channels, and stops working if the Bot is archived or no longer a
Bot. It cannot use `/mcp` or run Tasks through MCP. `/mcp` returns
`403 insufficient_scope` for a valid Bot-bound token.

An agent run's token or a team agent token leaves decisions to the person: it
cannot answer their questions or tool approvals, change Full Access or change
a session's credentials with `nuphos_update_credentials`. A new session it
starts with `nuphos_ask` starts without Full Access. `nuphos_list_teams` lists
the teams the caller can access. Tools cannot grant access the caller does not
have.

## Select GitHub credentials and identity

Call `nuphos_list_credentials(team_id, session_id)` for available options and the current selection, then `nuphos_update_credentials` with the same team and session IDs:

```json
{
  "team_id": "<team-id>",
  "session_id": "<session-id>",
  "github_installation_ids": ["<installation-id>"],
  "personal_credential_ids": ["github"],
  "team_identity": []
}
```

These three fields mirror the conversation credential picker. Omission preserves their stored value; an explicit `[]` clears them. An absent GitHub installation selection retains all installations available to the caller, while `[]` denies all. Personal credentials must belong to the caller. `team_identity: ["github"]` selects the team App identity; `[]` restores the preference for the caller's personal identity with team fallback. Selecting a personal credential grants standalone access; it is separate from identity preference on a team installation.

The existing cloud and service ID lists still use replacement semantics: an omitted or empty list revokes that category. Other categories the tool cannot name stay unchanged. Invalid list shapes return an error; unavailable IDs are filtered by the same resolver as `PATCH /agent/conversations/:sessionId/credentials`. The effective selection is returned in `enabled_for_session` and applies to the next run. Tasks under a Bot update their Bot's shared selection.

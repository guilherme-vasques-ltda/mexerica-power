// What happens to each collection the inherited code uses when a team or an account is erased
// (MEP-183). catalog.test.ts fails on a collection the code uses that is not here, and on a
// domain that touches a collection this catalog does not give it. A collection only a later
// domain will erase is `pending`: nothing erases it, and its job holds the receipt.
import { FIRST_HALF } from './catalog-first'
import { by, parent, pending, expires, kept, none } from './fates'

import type { Fate } from './fates'
import type { Kind } from './types'

export type { Fate } from './fates'

/**
 * Collections the origin stopped using (backend 0.185 and 0.186: the runtime registry and the
 * legacy computer share approvals). Their rows stay in a database that ran an older version, so
 * they keep their fate here although no code opens them any more.
 */
export const RETIRED_COLLECTIONS = new Set(['claude_code_runtimes', 'agent_device_share_approvals'])

/** Each collection: its fate when a team is erased, then when an account is. */
export const ORIGIN_CATALOG: Record<string, [team: Fate, account: Fate]> = {
  ...FIRST_HALF,
  file_transfer_admissions: [pending('D by the delimited _id prefix'), none('Keyed by team')],
  file_transfer_groups: [
    pending('Objects, then items, then groups; reconcile transfers/T/'),
    pending('Transfers the person made'),
  ],
  file_transfer_items: [
    pending('Objects, then items, then groups'),
    pending('Transfers the person made'),
  ],
  gitlab_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  jira_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  lark_agent_events: [kept('Event dedupe without a team key'), kept('Event dedupe')],
  lark_agent_threads: [pending('deleteLarkTeamBridgeState'), pending('The person’s mapping')],
  lark_chat_mappings: [pending('deleteLarkTeamBridgeState'), none('Team chat')],
  lark_pair_codes: [pending('deleteLarkTeamBridgeState'), pending('Codes the person made')],
  lark_reply_feedback: [pending('By C'), pending('By C')],
  lark_user_mappings: [pending('deleteLarkTeamBridgeState'), pending('The person’s mapping')],
  linear_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  mcp_oauth_auth_codes: [none('Personal grants'), by('account-identity')],
  mcp_oauth_clients: [
    kept('A public client; only the person’s grants go'),
    kept('A public client; only the person’s grants go'),
  ],
  mcp_oauth_refresh_tokens: [none('Personal grants'), by('account-identity')],
  memory_runtime_attributions: [
    pending('purgeConversationAttribution(C) and D(T)'),
    pending('Personal rows of U'),
  ],
  memory_runtime_ingest_events: [pending('purgeConversationIngestEvents(C)'), pending('By C')],
  memory_runtime_preview_activity: [
    pending('purgeConversationPreviewMemoryActivity(C)'),
    pending('By C'),
  ],
  memory_runtime_scores: [by('team-content'), none('An aggregate by team and lineage')],
  memory_runtime_turns: [
    pending('purgeConversationAttribution(C) and D(T)'),
    pending('Personal rows of U'),
  ],
  mfa_challenges: [none('Personal'), by('account-identity')],
  native_auth_sessions: [
    none('Personal'),
    by('account-identity', 'A handle with no identity yet goes by its TTL'),
  ],
  password_login_attempts: [
    none('Keyed by address'),
    expires('A defence quota, kept until its TTL'),
  ],
  permission_grant_proposals: [
    pending('Cancel the proposals that can still run, then D(T/C)'),
    pending('By C'),
  ],
  personal_credential_oauth_pending: [
    pending('Invalidate the callback and cancel the remote account'),
    pending('Invalidate the callback and cancel the remote account'),
  ],
  personal_credentials: [
    pending('deletePersonalCredential in strict mode, confirmed at the provider'),
    pending('Strict revocation, confirmed at the provider'),
  ],
  plans: [pending('Cancel the run first, then D(T)'), pending('D(no team and createdBy=U)')],
  plaud_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  posthog_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  push_devices: [by('team-push'), by('account-personal')],
  push_live_activity_sessions: [
    by('team-push', 'Sessions tied only to a conversation (C)'),
    by('account-personal'),
  ],
  revoked_conversation_sessions: [
    expires('Its TTL; a negative entry must outlive the credential'),
    expires('Its TTL'),
  ],
  revoked_conversation_tokens: [
    expires('Its TTL; a negative entry must outlive the credential'),
    expires('Its TTL'),
  ],
  runtime_auth_refusals: [by('team-content'), none('A runtime is a team’s')],
  runtime_image_change_events: [by('team-content'), none('A runtime is a team’s')],
  runtime_login_attempts: [
    pending('cancelRuntimeLogin, then D(T/R)'),
    pending('cancelRuntimeLogin, then D(U)'),
  ],
  sentry_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  skill_events: [
    pending('Bytes out of S3 before the metadata'),
    pending('teams/<T>/users/U scopes'),
  ],
  skill_name_claims: [
    pending('D by the full escaped, delimited prefix'),
    pending('By the person’s scopes'),
  ],
  skill_origins: [pending('D by scope'), pending('By the person’s scopes')],
  skill_records: [
    pending('Bytes out of S3 (versioned buckets) before the metadata'),
    pending('teams/<T>/users/U scopes'),
  ],
  slack_agent_events: [kept('Event dedupe without a team key'), kept('Event dedupe')],
  slack_agent_threads: [pending('deleteSlackWorkspaceMappings'), pending('The person’s mapping')],
  slack_assistant_thread_context: [
    kept('No team key; by C or a proven external tuple'),
    kept('No person key'),
  ],
  slack_channel_mappings: [
    pending('deleteSlackWorkspaceMappings, shared workspaces apart'),
    none('Team channel'),
  ],
  slack_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  slack_reply_feedback: [pending('By C'), pending('By C')],
  slack_user_mappings: [pending('deleteSlackWorkspaceMappings'), pending('The person’s mapping')],
  social_auth_attempts: [none('An attempt without a stable id'), expires('Its TTL')],
  supabase_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  team_byos_bindings: [
    pending('Disconnect binding by binding'),
    pending('Remove the person from memberAllowList'),
  ],
  team_home_layouts: [by('team-identity'), by('account-identity')],
  team_invitations: [by('team-identity'), by('account-identity')],
  team_mcp_servers: [by('team-content'), none('Team server')],
  team_migration_receipts: [
    pending('D by the erased destination, never by sourceTeamId'),
    none('Team record'),
  ],
  team_runtime_fallbacks: [by('team-runtimes'), none('Team setting')],
  team_webhook_deliveries: [pending('Disable, drain, then the deliveries'), none('Team hook')],
  team_webhooks: [pending('Disable and drain, the hook last'), none('Team hook')],
  teams: [
    parent('The team itself, removed last and only for its own deletion generation'),
    by('account-teams'),
  ],
  telegram_bots: [pending('D(T), with the webhook removed at Telegram'), none('A team’s bot')],
  telegram_chats: [pending('D(T)'), none('A team’s chat mapping')],
  telegram_partial_deliveries: [pending('D(T)'), none('Delivery state of a team’s chat')],
  telemetry_state: [kept('Installation state'), kept('Installation state')],
  trello_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  user_avatars: [by('team-identity'), by('account-identity')],
  user_sessions: [none('Personal'), by('account-identity')],
  user_team_sidebar_favorites: [by('team-identity'), by('account-identity')],
  users: [none('An account is not a team’s'), parent('The account itself, removed last')],
  vault_devices: [none('Personal'), by('account-vault')],
  vault_items: [none('Personal'), by('account-vault')],
  vault_locks: [none('Personal'), by('account-vault')],
  vercel_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  whatsapp_agents: [pending('D(T)'), pending('The person’s WhatsApp agent in each team')],
}

export const fateOf = (name: string, kind: Kind) => ORIGIN_CATALOG[name]?.[kind === 'team' ? 0 : 1]

/** Collections a job of this kind must still wait for: no eraser yet, or only part of one. */
export function pendingCollections(kind: Kind) {
  return Object.keys(ORIGIN_CATALOG).filter((name) => {
    const fate = fateOf(name, kind)!

    return 'pending' in fate || ('by' in fate && Boolean(fate.rest))
  })
}

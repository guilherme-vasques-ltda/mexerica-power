// The first half of ORIGIN_CATALOG, split for length (MEP-183).
import { by, parent, pending, expires, kept, none, external } from './fates'

import type { Fate } from './fates'

export const FIRST_HALF: Record<string, [team: Fate, account: Fate]> = {
  account_deletion_requests: [
    none('The deletion request is an account’s, not a team’s'),
    parent('The request is the trigger and the proof; it is completed last, without the address'),
  ],
  'agent_bot_import_files.chunks': [
    pending('GridFS: delete by file id and check both collections'),
    pending('GridFS, with its import'),
  ],
  'agent_bot_import_files.files': [
    pending('GridFS: delete by file id and check both collections'),
    pending('GridFS, with its import'),
  ],
  agent_bot_imports: [
    pending('discardBotImport, with the GridFS discard checked'),
    pending('Imports a person started'),
  ],
  agent_conversations: [
    pending('Inventory the conversations (C) and erase them after their children'),
    pending('Personal conversations without a team, and the person’s roles in living teams'),
  ],
  agent_device_access_audit: [
    pending('D(T/C) by its own fields'),
    pending('Audit retention to decide'),
  ],
  agent_device_exec_audit: [
    pending('D(T/C) by its own fields'),
    pending('Audit retention to decide'),
  ],
  agent_device_join_tokens: [
    pending('deleteDeviceJoinTokens for computers that go'),
    pending('D(U) for the tokens U issued'),
  ],
  agent_device_runtime_sessions: [pending('D(T/C)'), pending('Conversations of U')],
  agent_device_share_approvals: [
    pending('revokeTeamMemberAccess and forgetDeviceShares, then D(T)'),
    pending('Shares of the person’s computers'),
  ],
  agent_device_share_trusts: [
    pending('revokeTeamMemberAccess and forgetDeviceShares, then D(T)'),
    pending('Shares of the person’s computers'),
  ],
  agent_devices: [
    by(
      'team-boxes',
      'Grants (access[]) and sign-ins on computers that are not the team’s Boxes, and the pods of its managed runtimes (k8s)',
    ),
    pending('The person’s own computers, their grants and sign-ins'),
  ],
  agent_devices_forgotten: [
    pending('signIns[] and pendingResets[] inside forgotten computers'),
    pending('The person’s forgotten computers'),
  ],
  agent_events: [pending('D(sessionId in C)'), pending('D(sessionId in C)')],
  agent_instructions: [by('team-content'), by('account-personal')],
  agent_journal: [
    pending('WORM: no physical removal without an approved retention rule'),
    pending('WORM: no physical removal without an approved retention rule'),
  ],
  agent_journal_seal: [
    pending('Seal per conversation; the __global__ marker stays'),
    pending('Seal per conversation'),
  ],
  agent_memories: [by('team-content'), by('account-personal')],
  agent_messages: [pending('D(sessionId in C)'), pending('D(sessionId in C)')],
  agent_reminders: [
    pending('Stop the firing first, then D'),
    pending('Stop the firing first, then D'),
  ],
  agent_resource_links: [
    pending('D(T/C) with the conversations they link'),
    pending('Links of the person’s conversations'),
  ],
  agent_runtime_deletions: [by('team-runtimes'), none('A runtime is a team’s')],
  agent_runtime_metric_samples: [
    by('team-runtimes'),
    pending('Samples that carry the person’s id'),
  ],
  agent_runtime_quota_samples: [by('team-runtimes'), none('A runtime is a team’s')],
  agent_task_reports: [
    by('team-content', 'Reports tied only to a removed session'),
    pending('Reports of the person’s conversations'),
  ],
  agent_team_memories: [by('team-content'), none('Team memory; the team decides')],
  agent_team_memory_proposals: [
    by('team-content'),
    pending('Private proposals of U still pending'),
  ],
  agent_todos: [
    by('team-content', 'Todos tied only to a conversation (taskId in C)'),
    pending('Todos of the person’s conversations'),
  ],
  agent_token_usage: [
    pending('D(T/C); an accounting aggregate keeps no person id'),
    pending('The person’s own usage'),
  ],
  agent_trace_events: [
    pending('purgeConversationTraces(C) after the writers stop'),
    pending('Traces of the person’s conversations'),
  ],
  agent_trace_payloads: [
    pending('purgeConversationTraces(C) after the writers stop'),
    pending('Traces of the person’s conversations'),
  ],
  agent_trigger_executions: [by('team-content'), by('account-personal')],
  agent_trigger_history: [
    pending('After deleteTrigger, by T, C and proven personal triggers'),
    pending('Proven personal triggers'),
  ],
  agent_triggers: [pending('deleteTrigger first'), pending('Personal triggers')],
  architecture_diagrams: [by('team-content'), none('Team content')],
  asana_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  auto_mode_authorizations: [pending('D(C)'), pending('D(U)')],
  board_folders: [by('team-content'), none('Team content')],
  board_order_locks: [pending('D(_id T), the team’s Board order lock'), none('Keyed by team')],
  boards: [by('team-content'), none('Team content')],
  box_usage_samples: [by('team-boxes'), none('Usage of a team’s Boxes')],
  canva_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  claude_code_runtimes: [by('team-runtimes'), none('A runtime is a team’s')],
  cli_tokens: [by('team-identity'), by('account-identity')],
  cloudflare_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  cloudflare_oauth_result: [
    pending('Revoke the connection not yet adopted, then D(T)'),
    pending('D(requester U)'),
  ],
  collections: [
    external('The catalog of the customer’s own MongoDB, read by the database catalog'),
    external('The customer’s own database'),
  ],
  computer_alert_subscriptions: [none('Personal subscriptions'), by('account-personal')],
  connector_oauth_ready: [
    pending('Revoke the connection not yet adopted, then D(T)'),
    pending('D(requester U)'),
  ],
  conversation_token_links: [
    expires('Its TTL; erasing early could make a revoked credential valid again'),
    expires('Its TTL'),
  ],
  cost_dashboards: [
    pending('Extract the cascade from the route'),
    pending('Only visibility personal'),
  ],
  cost_panel_alerts: [pending('With its dashboard'), pending('With its dashboard')],
  cost_panel_snapshots: [pending('With its dashboard'), pending('With its dashboard')],
  cost_panels: [pending('With its dashboard'), pending('With its dashboard')],
  database_change_requests: [
    pending('Cancel the operations, children before the connection'),
    pending('Rows the person made in living teams'),
  ],
  database_connections: [
    pending('Never the external database itself; children first'),
    pending('Connections stay with the team'),
  ],
  database_metric_samples: [pending('With its connection'), none('Team data')],
  database_query_audits: [
    pending('Audit retention to decide'),
    pending('Audit retention to decide'),
  ],
  designs: [by('team-content'), none('Team content')],
  desktop_crash_report_metadata: [
    expires('Seven-day TTL; no team identifier'),
    expires('Seven-day TTL; no account identifier'),
  ],
  device_logins: [by('team-identity'), by('account-identity')],
  discord_agent_threads: [pending('disconnectDiscord(T)'), pending('The person’s mapping')],
  discord_channel_mappings: [pending('disconnectDiscord(T)'), none('Team channel')],
  discord_decisions: [pending('By C or a proven external tuple'), pending('By C')],
  discord_events: [pending('By C or a proven external tuple'), pending('By C')],
  discord_gateway_leases: [kept('A global lease, never per team'), kept('A global lease')],
  discord_installations: [
    pending('disconnectDiscord(T), per generation'),
    none('Team installation'),
  ],
  discord_pending_oauth: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
  discord_session_messages: [pending('By C'), pending('By C')],
  discord_user_mappings: [pending('disconnectDiscord(T)'), pending('The person’s mapping')],
  download_link_emails: [
    none('Keyed by address, not by team'),
    expires('Its TTL, unless the address is verified and the match certain'),
  ],
  email_otps: [
    none('Keyed by address, not by team'),
    expires('Its TTL, unless the address is verified and the match certain'),
  ],
  feedback_reports: [
    kept('A public entry with no trusted team or person key; outside the cascade'),
    kept('A public entry with no trusted person key'),
  ],
  figma_oauth_pending: [pending('Invalidate the state, then D(T)'), pending('D(requester U)')],
}

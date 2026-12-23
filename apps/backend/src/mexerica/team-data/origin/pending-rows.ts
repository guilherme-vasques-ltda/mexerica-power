// Where the rows of a deleted team, and of an account being deleted, are in each collection the
// catalog still marks `pending` (MEP-1765). Read only: a dry run counts them, and nothing here
// erases. pending-rows.test.ts fails when a pending collection has no way to be found.
import { db } from '@/lib/db'

import { teamPrefix } from '../sign-in-erasure'

import { sameId } from './steps'

import type { Target } from './types'
import type { Document } from 'mongodb'

/** What the rows are found by: the id in either form, and the ids of what hangs from it. */
type RowKeys = Pick<Target, 'id' | 'oid'> & { sessions: string[]; importFiles: unknown[] }
type TeamKeys = RowKeys & { boxes: string[] }
type AccountKeys = RowKeys & Record<'dashboards' | 'panels' | 'transferGroups', unknown[]>

type Where<Keys> = (keys: Keys) => Document

const eitherForm = ({ id, oid }: Pick<Target, 'id' | 'oid'>) => ({ $in: [oid, sameId(id)] })
/** Any of these fields holds the id. */
const named =
  (...fields: string[]): Where<RowKeys> =>
  (keys) => ({ $or: fields.map((field) => ({ [field]: eitherForm(keys) })) })
const session =
  (field: string): Where<RowKeys> =>
  ({ sessions }) => ({ [field]: { $in: sessions } })
/** By the person, or by a conversation of theirs. */
const namedOrSession =
  (field: string, ...fields: string[]): Where<RowKeys> =>
  (keys) => ({ $or: [named(...fields)(keys), session(field)(keys)] })
const team = named
/** By a conversation of the team, only in a row that names no team. */
const sessionAlone =
  (field: string, teamField = 'teamId'): Where<RowKeys> =>
  (keys) => ({ ...session(field)(keys), [teamField]: null })
const teamOrSession =
  (field: string, teamField = 'teamId'): Where<RowKeys> =>
  (keys) => ({ $or: [named(teamField)(keys), sessionAlone(field, teamField)(keys)] })
const scope =
  (field: string): Where<RowKeys> =>
  ({ id }) => ({ [field]: new RegExp(`^teams/${id}(?:/|$)`, 'i') })
const personScope =
  (field: string): Where<RowKeys> =>
  ({ id }) => ({ [field]: new RegExp(`^teams/[^/]+/users/${id}(?:/|$)`, 'i') })
const importFile = {
  chunks: ({ importFiles }: RowKeys) => ({ files_id: { $in: importFiles } }),
  files: ({ importFiles }: RowKeys) => ({ _id: { $in: importFiles } }),
}
const seal = ({ sessions }: RowKeys) => ({ _id: { $in: sessions.map((id) => `s:${id}`) } })

export const PENDING_TEAM_ROWS: Record<string, Where<TeamKeys>> = {
  'agent_bot_import_files.chunks': importFile.chunks,
  'agent_bot_import_files.files': importFile.files,
  agent_bot_imports: team('teamId'),
  agent_conversations: team('teamId'),
  agent_device_access_audit: team('teamId'),
  agent_device_exec_audit: teamOrSession('sessionId'),
  agent_device_join_tokens: ({ boxes }) => ({ deviceId: { $in: boxes } }),
  agent_device_runtime_sessions: teamOrSession('sessionId'),
  agent_device_share_approvals: team('teamId'),
  agent_device_share_trusts: team('teamId'),
  agent_devices: team(
    'access.teamId',
    'signIns.teamId',
    'removedAgents.teamId',
    'pendingResets.teamId',
  ),
  agent_devices_forgotten: team('signIns.teamId', 'pendingResets.teamId'),
  agent_events: session('conversationId'),
  agent_journal: teamOrSession('sessionId', 'actor.teamId'),
  agent_journal_seal: seal,
  agent_messages: session('sessionId'),
  agent_reminders: teamOrSession('sessionId'),
  agent_resource_links: teamOrSession('sessionId'),
  agent_task_reports: sessionAlone('sessionId'),
  agent_todos: sessionAlone('taskId'),
  agent_token_usage: teamOrSession('sessionId'),
  agent_trigger_history: teamOrSession('targetSessionId'),
  agent_triggers: teamOrSession('targetSessionId'),
  auto_mode_authorizations: session('conversationId'),
  board_order_locks: team('_id'),
  cost_dashboards: team('teamId'),
  cost_panel_alerts: team('teamId'),
  cost_panel_snapshots: team('teamId'),
  cost_panels: team('teamId'),
  database_change_requests: team('teamId'),
  database_connections: team('teamId'),
  database_metric_samples: team('teamId'),
  database_query_audits: teamOrSession('sessionId'),
  discord_agent_threads: teamOrSession('sessionId'),
  discord_channel_mappings: team('teamId'),
  discord_decisions: teamOrSession('sessionId'),
  discord_installations: team('teamId'),
  discord_session_messages: teamOrSession('sessionId'),
  discord_user_mappings: team('teamId'),
  file_transfer_admissions: ({ id }) => ({ _id: teamPrefix(`${id}:`) }),
  file_transfer_groups: teamOrSession('sessionId'),
  file_transfer_items: team('teamId'),
  lark_agent_threads: teamOrSession('sessionId'),
  lark_chat_mappings: team('teamId'),
  lark_pair_codes: team('teamId'),
  lark_reply_feedback: session('sessionId'),
  lark_user_mappings: team('teamId'),
  memory_runtime_attributions: teamOrSession('conversationId'),
  memory_runtime_ingest_events: teamOrSession('conversationId'),
  memory_runtime_preview_activity: session('conversationId'),
  memory_runtime_turns: teamOrSession('conversationId'),
  permission_grant_proposals: teamOrSession('sessionId'),
  personal_credential_oauth_pending: team('teamId'),
  personal_credentials: team('teamId'),
  plans: teamOrSession('sourceConversationId'),
  push_live_activity_sessions: sessionAlone('sessionId'),
  runtime_login_attempts: team('teamId'),
  skill_events: scope('scope'),
  skill_name_claims: scope('_id'),
  skill_origins: scope('_id'),
  skill_records: scope('scope'),
  slack_agent_threads: teamOrSession('sessionId'),
  slack_channel_mappings: team('teamId'),
  slack_reply_feedback: session('sessionId'),
  slack_user_mappings: team('teamId'),
  team_byos_bindings: team('_id'),
  team_migration_receipts: team('teamId'),
  team_webhook_deliveries: team('teamId'),
  team_webhooks: team('teamId'),
  telegram_bots: team('teamId'),
  telegram_chats: team('teamId'),
  whatsapp_agents: teamOrSession('sessionId'),
}

/**
 * Rows that are the person's or name them. What of these stays with a team that goes on is for the
 * eraser to decide; this only says where they are.
 */
export const PENDING_ACCOUNT_ROWS: Record<string, Where<AccountKeys>> = {
  'agent_bot_import_files.chunks': importFile.chunks,
  'agent_bot_import_files.files': importFile.files,
  agent_bot_imports: named('userId'),
  agent_conversations: named('userId'),
  agent_device_access_audit: named('ownerUserId', 'actorUserId', 'previous.userIds'),
  agent_device_exec_audit: named('ownerUserId', 'actorUserId', 'conversationOwnerUserId'),
  agent_device_join_tokens: named('userId'),
  agent_device_runtime_sessions: namedOrSession('sessionId', 'ownerUserId', 'lastActorUserId'),
  agent_device_share_approvals: named('ownerId', 'actorId'),
  agent_device_share_trusts: named('ownerId', 'actorId'),
  agent_devices: named(
    'userId',
    'access.userIds',
    'addedAgents.userId',
    'box.createdBy',
    'pendingResets.actorId',
    'removedAgents.actorId',
    'signIns.userId',
  ),
  agent_devices_forgotten: named('userId', 'pendingResets.actorId', 'signIns.userId'),
  agent_events: namedOrSession('conversationId', 'userId'),
  agent_journal: namedOrSession('sessionId', 'actor.userId'),
  agent_journal_seal: seal,
  agent_messages: namedOrSession('sessionId', 'userId', 'origin.userId', 'feedback.userId'),
  agent_reminders: namedOrSession('sessionId', 'userId', 'createdBy'),
  agent_resource_links: session('sessionId'),
  // A computer's samples name its owner inside the runtime id: `local_<user>_<device>`.
  agent_runtime_metric_samples: ({ id }) => ({ runtimeId: teamPrefix(`local_${id}_`) }),
  agent_task_reports: namedOrSession('sessionId', 'userId'),
  agent_team_memory_proposals: named('userId', 'draftCapsule.authorUserId'),
  agent_todos: namedOrSession('taskId', 'userId'),
  agent_token_usage: namedOrSession('sessionId', 'userId', 'actorUserId'),
  agent_trigger_history: namedOrSession('targetSessionId', 'userId', 'actorId'),
  agent_triggers: namedOrSession('targetSessionId', 'userId'),
  auto_mode_authorizations: namedOrSession('conversationId', 'userId'),
  cost_dashboards: ({ dashboards }) => ({ _id: { $in: dashboards } }),
  cost_panel_alerts: ({ panels }) => ({ panelId: { $in: panels } }),
  cost_panel_snapshots: ({ dashboards }) => ({ dashboardId: { $in: dashboards } }),
  cost_panels: ({ dashboards }) => ({ dashboardId: { $in: dashboards } }),
  database_change_requests: named(
    'requesterUserId',
    'authorizedExecutorUserIds',
    'approvals.userId',
    'events.actorUserId',
    'policySnapshot.updatedBy',
  ),
  database_connections: named(
    'createdBy',
    'updatedBy',
    'access.ownerUserId',
    'access.memberAllowList',
    'access.updatedBy',
    'changeApprovalPolicy.updatedBy',
  ),
  database_query_audits: namedOrSession('sessionId', 'userId'),
  discord_agent_threads: namedOrSession('sessionId', 'agentUserId'),
  discord_decisions: namedOrSession('sessionId', 'actorUserId'),
  discord_session_messages: session('sessionId'),
  discord_user_mappings: named('nuphosUserId'),
  file_transfer_groups: namedOrSession('sessionId', 'userId', 'retainedBy'),
  file_transfer_items: ({ transferGroups }) => ({ groupId: { $in: transferGroups } }),
  lark_agent_threads: namedOrSession('sessionId', 'agentUserId'),
  lark_pair_codes: named('nuphosUserId'),
  lark_reply_feedback: session('sessionId'),
  lark_user_mappings: named('nuphosUserId', 'createdBy'),
  memory_runtime_attributions: namedOrSession('conversationId', 'userId'),
  memory_runtime_ingest_events: namedOrSession('conversationId', 'userId'),
  memory_runtime_preview_activity: session('conversationId'),
  memory_runtime_turns: namedOrSession('conversationId', 'userId'),
  permission_grant_proposals: namedOrSession('sessionId', 'createdByUserId', 'decidedByUserId'),
  personal_credential_oauth_pending: named('userId'),
  personal_credentials: named('userId'),
  plans: namedOrSession(
    'sourceConversationId',
    'createdBy',
    'approvedBy',
    'rejectedBy',
    'approvals.userId',
    'actions.authorizedExecutorUserIds',
    'actions.events.actorUserId',
    'steps.jobs.commands.executedBy',
  ),
  runtime_login_attempts: named('userId'),
  skill_events: (keys) => ({ $or: [personScope('scope')(keys), named('actorUserId')(keys)] }),
  skill_name_claims: personScope('_id'),
  skill_origins: (keys) => ({ $or: [personScope('_id')(keys), named('installedByUserId')(keys)] }),
  skill_records: (keys) => ({
    $or: [
      personScope('scope')(keys),
      named('createdByUserId', 'updatedByUserId', 'deletedByUserId')(keys),
    ],
  }),
  slack_agent_threads: namedOrSession('sessionId', 'agentUserId'),
  slack_reply_feedback: session('sessionId'),
  slack_user_mappings: named('nuphosUserId', 'createdBy'),
  team_byos_bindings: named('awsRoles.access.memberAllowList', 'awsRoles.access.ownerUserId'),
  whatsapp_agents: namedOrSession('sessionId', 'userId'),
}

/** Pending for an account, and with nothing in the row that leads back to it. */
export const UNFOUND_ACCOUNT_ROWS: Record<string, string> = {
  native_auth_sessions: 'Only a handle with no identity yet is left, and it goes by its TTL',
}

const idsOf = async (name: string, filter: Document, field = '_id') => {
  const cursor = db()
    .collection(name)
    .find(filter, { projection: { [field]: 1 } })

  return (await cursor.toArray()).flatMap((row) => (row[field] as unknown) ?? [])
}

async function rowKeys({ id, oid }: Pick<Target, 'id' | 'oid'>, field: string): Promise<RowKeys> {
  const mine = named(field)({ id, oid, sessions: [], importFiles: [] })

  return {
    id,
    oid,
    sessions: (await idsOf('agent_conversations', mine, 'sessionId')) as string[],
    importFiles: await idsOf('agent_bot_imports', mine, 'fileId'),
  }
}

async function teamKeys(target: Pick<Target, 'id' | 'oid'>): Promise<TeamKeys> {
  const box = { 'box.teamId': sameId(target.id) }

  return {
    ...(await rowKeys(target, 'teamId')),
    boxes: (await idsOf('agent_devices', box, 'deviceId')) as string[],
  }
}

async function accountKeys(target: Pick<Target, 'id' | 'oid'>): Promise<AccountKeys> {
  const keys = await rowKeys(target, 'userId')
  const personal = { visibility: 'personal', createdBy: eitherForm(target) }
  const dashboards = await idsOf('cost_dashboards', personal)

  return {
    ...keys,
    dashboards,
    panels: await idsOf('cost_panels', { dashboardId: { $in: dashboards } }),
    transferGroups: await idsOf('file_transfer_groups', named('userId')(keys)),
  }
}

const filters = <Keys>(rows: Record<string, Where<Keys>>, keys: Keys) =>
  Object.entries(rows).map(([name, where]) => [name, where(keys)] as const)

/** How many rows each pending collection still has for the target; the empty ones are left out. */
export async function countPendingRows(target: Pick<Target, 'kind' | 'id' | 'oid'>) {
  const pending =
    target.kind === 'team'
      ? filters(PENDING_TEAM_ROWS, await teamKeys(target))
      : filters(PENDING_ACCOUNT_ROWS, await accountKeys(target))
  const counts: Record<string, number> = {}

  for (const [name, filter] of pending) {
    const found = await db().collection(name).countDocuments(filter)

    if (found) counts[name] = found
  }

  return counts
}

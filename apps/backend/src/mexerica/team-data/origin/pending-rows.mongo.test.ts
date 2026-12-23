// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { createHash } from 'node:crypto'

import { EJSON } from 'bson'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { NOW, ago, col, reset, seedTeam, seedUser } from './fixtures'
import { PENDING_ACCOUNT_ROWS, PENDING_TEAM_ROWS } from './pending-rows'
import { dryRunOriginErasure } from './run'

/** One row in every pending collection, all of one person in one team, in the shape it is stored. */
function rowsOf(teamId: ObjectId, user: ObjectId): Record<string, Record<string, unknown>> {
  const team = teamId.toHexString()
  const userId = user.toHexString()
  const sessionId = `s-${team}`
  const deviceId = `d-${team}`
  const fileId = new ObjectId()
  const dashboardId = new ObjectId()
  const panelId = new ObjectId()
  const groupId = new ObjectId()
  const scope = `teams/${team}/users/${userId}`
  const thread = { teamId, sessionId, agentUserId: userId }

  return {
    'agent_bot_import_files.chunks': { files_id: fileId, n: 0 },
    'agent_bot_import_files.files': { _id: fileId },
    agent_bot_imports: { teamId: team, userId, fileId },
    agent_conversations: { teamId: team, userId, sessionId },
    agent_device_access_audit: { teamId: team, ownerUserId: userId },
    agent_device_exec_audit: { teamId: team, sessionId, actorUserId: userId },
    agent_device_join_tokens: { _id: `token-${team}`, userId, deviceId },
    agent_device_runtime_sessions: { teamId: team, sessionId, ownerUserId: userId },
    agent_device_share_approvals: { teamId: team, ownerId: userId },
    agent_device_share_trusts: { _id: `trust-${team}`, teamId: team, ownerId: userId },
    agent_devices: { userId, deviceId, box: { teamId: team }, access: [{ teamId: team }] },
    agent_devices_forgotten: { userId, deviceId, signIns: [{ teamId: team, userId }] },
    agent_events: { conversationId: sessionId, userId },
    agent_journal: { sessionId, actor: { teamId: team, userId } },
    agent_journal_seal: { _id: `s:${sessionId}` },
    agent_messages: { sessionId, userId },
    agent_reminders: { teamId: team, sessionId, userId },
    agent_resource_links: {
      conversationId: new ObjectId(),
      teamId: team,
      sessionId,
      resource: { key: `r-${team}` },
    },
    agent_runtime_metric_samples: { runtimeId: `local_${userId}_${deviceId}`, at: NOW },
    agent_task_reports: { sessionId, userId },
    agent_team_memory_proposals: { teamId: team, userId, idempotencyKey: `k-${team}` },
    agent_todos: { taskId: sessionId, userId },
    agent_token_usage: { teamId: team, sessionId, userId },
    agent_trigger_history: { teamId: team, targetSessionId: sessionId, userId },
    agent_triggers: { teamId: team, targetSessionId: sessionId, userId },
    auto_mode_authorizations: { conversationId: sessionId, userId },
    board_order_locks: { _id: team },
    cost_dashboards: { _id: dashboardId, teamId, visibility: 'personal', createdBy: userId },
    cost_panel_alerts: { teamId, panelId },
    cost_panel_snapshots: { teamId, dashboardId, panelId },
    cost_panels: { _id: panelId, teamId, dashboardId, createdBy: userId },
    database_change_requests: { teamId, requesterUserId: userId },
    database_connections: { teamId, createdBy: userId },
    database_metric_samples: { teamId },
    database_query_audits: { teamId, sessionId, userId },
    discord_agent_threads: thread,
    discord_channel_mappings: { teamId },
    discord_decisions: { teamId, sessionId, actorUserId: userId },
    discord_installations: { teamId },
    discord_session_messages: { teamId, sessionId },
    discord_user_mappings: { teamId, nuphosUserId: userId },
    file_transfer_admissions: { _id: `${team}:2001-06-01T12` },
    file_transfer_groups: { _id: groupId, teamId, userId, sessionId },
    file_transfer_items: { teamId, groupId },
    lark_agent_threads: thread,
    lark_chat_mappings: { teamId },
    lark_pair_codes: { teamId, nuphosUserId: userId },
    lark_reply_feedback: { sessionId },
    lark_user_mappings: { teamId, nuphosUserId: userId },
    memory_runtime_attributions: { teamId: team, conversationId: sessionId, userId },
    memory_runtime_ingest_events: { teamId: team, conversationId: sessionId, userId },
    memory_runtime_preview_activity: { conversationId: sessionId },
    memory_runtime_turns: { teamId: team, conversationId: sessionId, userId },
    permission_grant_proposals: { teamId: team, sessionId, createdByUserId: userId },
    personal_credential_oauth_pending: { teamId: team, userId },
    personal_credentials: { teamId: team, userId },
    plans: { teamId: team, sourceConversationId: sessionId, createdBy: userId },
    push_live_activity_sessions: { sessionId, tokens: [] },
    runtime_login_attempts: { teamId: team, userId },
    skill_events: { scope, actorUserId: userId },
    skill_name_claims: { _id: `${scope}/skills/one` },
    skill_origins: { _id: `${scope}/skills/one`, scope },
    skill_records: { scope, name: 'one' },
    slack_agent_threads: thread,
    slack_channel_mappings: { teamId },
    slack_reply_feedback: { sessionId },
    slack_user_mappings: { teamId, nuphosUserId: userId },
    team_byos_bindings: { _id: teamId, awsRoles: [{ access: { memberAllowList: [userId] } }] },
    team_migration_receipts: { teamId },
    team_webhook_deliveries: { teamId: team },
    team_webhooks: { teamId: team },
    telegram_bots: { teamId: team },
    telegram_chats: { teamId: team },
    whatsapp_agents: { teamId: team, sessionId, userId },
  }
}

/** A hash of every document of the database, by collection. */
async function fingerprint() {
  const all: Record<string, string> = {}

  for (const { name } of await db().listCollections({ type: 'collection' }).toArray()) {
    const hash = createHash('sha256')

    for (const row of await col(name).find().sort({ _id: 1 }).toArray())
      hash.update(EJSON.stringify(row))
    all[name] = hash.digest('hex')
  }

  return all
}

/** Collections whose rows hold both a team and a conversation, by the conversation's field. */
const CITING = {
  agent_task_reports: 'sessionId',
  agent_todos: 'taskId',
  database_query_audits: 'sessionId',
}

const each = (names: string[], rows: number) =>
  Object.fromEntries(names.map((name) => [name, rows]))

describe.skipIf(!process.env.TEST_MONGODB_URI)('counting what no eraser takes yet', () => {
  let person: ObjectId
  let stranger: ObjectId
  let team: ObjectId
  let living: ObjectId

  beforeAll(async () => {
    await connectDb()
    await reset()
    person = await seedUser(`${new ObjectId().toHexString()}@x.test`)
    stranger = await seedUser(`${new ObjectId().toHexString()}@x.test`)
    team = await seedTeam(person, ago(31))
    living = await seedTeam(person)
    // The person is in a living team too, and someone else has a team of their own.
    for (const [teamId, userId] of [
      [team, person],
      [living, person],
      [await seedTeam(stranger), stranger],
    ] as const)
      for (const [name, row] of Object.entries(rowsOf(teamId, userId)))
        await col(name).insertOne({ ...row })
    // A row of another team that cites one of this team's conversations stays the other team's.
    for (const [name, field] of Object.entries(CITING))
      await col(name).insertOne({
        teamId: living.toHexString(),
        [field]: `s-${team.toHexString()}`,
      })
    // An id that only starts like the team's is another id.
    await col('team_webhooks').insertOne({ teamId: `${team.toHexString()}0` })
    await col('file_transfer_admissions').insertOne({
      _id: `${team.toHexString()}0:2001-06-01T12` as never,
    })
    for (const user of [person, stranger])
      await col('account_deletion_requests').insertOne({
        _id: user.toHexString() as never,
        requestedAt: ago(31),
        dueAt: ago(1),
        status: 'pending',
      })
  })
  afterAll(async () => {
    await closeDb()
  })

  test("finds each row of the team and the account, no one else's, and writes nothing", async () => {
    const before = await fingerprint()
    const report = await dryRunOriginErasure(NOW)
    const pending = (id: ObjectId) =>
      report.find(({ job }) => job.includes(id.toHexString()))?.pending

    expect(pending(team)).toEqual(each(Object.keys(PENDING_TEAM_ROWS), 1))
    // The conversation cited is the person's, so for the account those rows are found too.
    expect(pending(person)).toEqual({
      ...each(Object.keys(PENDING_ACCOUNT_ROWS), 2),
      ...each(Object.keys(CITING), 3),
    })
    expect(pending(stranger)).toEqual(each(Object.keys(PENDING_ACCOUNT_ROWS), 1))
    expect(await fingerprint()).toEqual(before)
  })
})

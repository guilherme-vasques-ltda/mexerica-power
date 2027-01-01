// What goes with a deleted Bot, collection by collection (MEP-1606). Every step finds its rows by
// the ids kept in the deletion, so it may run any number of times and only ever takes the Bot's.
import { randomUUID } from 'node:crypto'

import { removeChannelAgent } from '@/lib/agent/db/bot-membership'
import { agentConversations } from '@/lib/agent/db/shared'
import { purgeConversationAttribution } from '@/lib/agent/memory-slots/attribution-db'
import { purgeConversationTraces } from '@/lib/agent/trace-store/store'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { deleteTrigger } from '@/lib/agent/trigger-service/delete'
import { db } from '@/lib/db'
import { cliTokens, revokeCliToken } from '@/lib/identity/cli-tokens'
import { revokeSessionTokens } from '@/lib/internal-token/revocation'

import { releaseAttachments } from '../computer-wait/attachments'
import { computerWaits } from '../computer-wait/store'
import { documents } from '../drive/storage'
import { privatePackets, privateRooms } from '../private-rooms/store'

import { sharedWithBot } from './documents'

import type { BotDeletion } from './store'
import type { ObjectId } from 'mongodb'

type Ids = Pick<BotDeletion, '_id' | 'teamId' | 'userId' | 'sessionIds'>
type Row = Record<string, unknown>

/** Rows of the conversations themselves, by the field that names the conversation. */
export const BY_SESSION: Record<string, string> = {
  agent_messages: 'sessionId',
  // Only the memories kept for one conversation name it; the person's own do not, and stay.
  agent_memories: 'restrictedToSessionId',
  agent_events: 'conversationId',
  agent_reminders: 'sessionId',
  agent_resource_links: 'sessionId',
  agent_task_reports: 'sessionId',
  agent_todos: 'taskId',
  agent_trigger_history: 'targetSessionId',
  auto_mode_authorizations: 'conversationId',
  agent_device_runtime_sessions: 'sessionId',
  push_live_activity_sessions: 'sessionId',
  memory_runtime_ingest_events: 'conversationId',
  memory_runtime_preview_activity: 'conversationId',
  mexerica_attachment_texts: 'sessionId',
  mexerica_automation_permissions: 'sessionId',
  mexerica_routine_notices: 'sessionId',
  mexerica_bot_interviews: 'sessionId',
  mexerica_bot_comparisons: 'sessionId',
  mexerica_bot_instruction_versions: 'sessionId',
  mexerica_message_search_index: 'sessionId',
  mexerica_berga_autopilot_audit: 'sessionId',
  mexerica_berga_autopilot_proposals: 'sessionId',
  mexerica_berga_councils: 'originSessionId',
  mexerica_berga_council_dismissals: 'sessionId',
  mexerica_berga_brief_signals: 'sessionId',
  mexerica_berga_specialist_receipts: 'sessionId',
  mexerica_computer_access_grants: 'sessionId',
  mexerica_computer_waits: 'sessionId',
  mexerica_chat_receipts: 'sessionId',
  mexerica_voice_requests: 'sessionId',
  mexerica_coding_marked_bots: '_id',
  mexerica_chat_setting_proposals: 'sessionId',
  mexerica_conversation_file_moves: 'sessionId',
  mexerica_conversation_rewinds: 'sessionId',
  mexerica_device_app_human_turns: 'sessionId',
  mexerica_held_messages: 'sessionId',
  mexerica_idle_compactions: 'sessionId',
  mexerica_linear_item_links: 'sessionId',
  mexerica_project_issue_tasks: 'sessionId',
  mexerica_loops: 'sessionId',
  mexerica_goals: 'sessionId',
  mexerica_alone_actions: 'sessionId',
  mexerica_mcp_elicitations: 'sessionId',
  mexerica_mcp_external_reads: 'sessionId',
  mexerica_official_mcp_kept_accounts: '_id',
  mexerica_project_limits: '_id',
  mexerica_meeting_transcripts: 'sessionId',
  mexerica_moderation_reports: 'evidence.target.conversationId',
  mexerica_outside_suspect_turns: '_id',
  mexerica_rewound_messages: 'sessionId',
  mexerica_scheduled_checks: 'sessionId',
  mexerica_slack_decision_reconcile_jobs: 'sessionId',
  mexerica_turn_pauses: 'sessionId',
  mexerica_trigger_items: 'sessionId',
  permission_grant_proposals: 'sessionId',
  slack_agent_threads: 'sessionId',
  slack_reply_feedback: 'sessionId',
  lark_agent_threads: 'sessionId',
  lark_reply_feedback: 'sessionId',
  discord_agent_threads: 'sessionId',
  discord_decisions: 'sessionId',
  discord_session_messages: 'sessionId',
  whatsapp_agents: 'sessionId',
}

/** The Bot's own settings, permissions and pending work, by the field that names the Bot. */
export const BY_BOT: Record<string, string> = {
  mexerica_bot_voice: '_id',
  mexerica_research_corrections: 'botId',
  mexerica_drive_source_watches: 'botId',
  mexerica_automation_permissions: 'botId',
  mexerica_bot_initiative: 'botId',
  mexerica_bot_packages: '_id',
  mexerica_bot_packs: '_id',
  mexerica_bot_pack_sessions: 'botId',
  mexerica_image_orders: 'botId',
  mexerica_fal_passes: 'botId',
  mexerica_fal_requests: 'botId',
  mexerica_bot_dispatch_deliveries: 'botId',
  mexerica_bot_dispatch_sessions: 'botId',
  mexerica_connection_policies: 'botId',
  mexerica_linear_grants: 'botId',
  mexerica_plugin_work: 'binding.botId',
  mexerica_device_app_calls: 'botId',
  mexerica_device_app_cards: 'botId',
  mexerica_device_app_grants: 'botId',
  mexerica_gmail_reviews: 'botId',
  mexerica_coding_plans: 'botId',
  mexerica_transcription_bot_tools: '_id',
  mexerica_transcription_jobs: 'botId',
  mexerica_prototypes: 'botId',
  mexerica_public_bots_turns: 'botId',
  mexerica_public_bots_usage: 'botId',
  mexerica_alone_actions: 'botId',
  mexerica_berga_autonomy: 'botId',
  mexerica_research_sources: 'botId',
  mexerica_plan_status_approvals: 'scope.botId',
  mexerica_berga_route_policies: 'botId',
  mexerica_berga_councils: 'participantBotIds',
}

const rows = (name: string) => db().collection<Row>(name)
const mine = ({ teamId, userId }: Ids) => ({ teamId, userId })

/** Triggers go by the product's own path, which also takes their schedule and provider side. */
export async function eraseTriggers({ sessionIds }: Ids) {
  for (const trigger of await agentTriggers()
    .find({ targetSessionId: { $in: sessionIds } }, { projection: { _id: 1, userId: 1 } })
    .toArray())
    if (trigger._id) await deleteTrigger(trigger._id.toHexString(), trigger.userId)
}

/** Every key these conversations or the Bot were given stops working. */
export async function revokeAccess(ids: Ids) {
  await revokeSessionTokens(ids.sessionIds, 'deleted')
  for (const token of await cliTokens()
    .find({ userId: ids.userId, botSessionId: ids._id }, { projection: { _id: 1 } })
    .toArray())
    await revokeCliToken(ids.userId, token._id.toHexString())
}

/** What only names the Bot stays with its owner or its chat, without the Bot. */
async function unlink(ids: Ids) {
  const botId = ids._id
  const sessions = { $in: ids.sessionIds }
  const inBridge = { $or: [{ 'grants.channel': sessions }, { 'turns.channel': sessions }] }

  for (const chat of await agentConversations()
    .find(
      { teamId: ids.teamId, kind: 'channel', agentSessionIds: botId },
      { projection: { sessionId: 1 } },
    )
    .toArray())
    await removeChannelAgent(chat.sessionId, botId)
  await rows('agent_conversations').updateMany(
    { teamId: ids.teamId, leadAgentSessionId: botId },
    { $unset: { leadAgentSessionId: '' } },
  )
  // Its Tasks and any Bot made under it stay; without this they would hang from nothing.
  await rows('agent_conversations').updateMany(
    { teamId: ids.teamId, parentSessionId: { $in: ids.sessionIds } },
    { $unset: { parentSessionId: '' } },
  )
  // The sequence moves on so a save already under way does not put the permission back.
  await documents().updateMany(sharedWithBot(ids), {
    $pull: { grants: { kind: 'bot', id: { $in: ids.sessionIds } } },
    $inc: { sequence: 1 },
  } as never)
  await rows('mexerica_official_mcp_connections').updateMany({ botIds: botId }, {
    $pull: { botIds: botId },
  } as never)
  await rows('mexerica_otto_connections').updateMany({ botIds: botId }, {
    $pull: { botIds: botId },
  } as never)
  await rows('mexerica_image_choices').updateMany({ _id: ids.userId as never }, {
    $pull: { bots: botId, relayBots: botId },
  } as never)
  for (const each of ['mexerica_calendly_connections', 'mexerica_todoist_connections'])
    await rows(each).updateMany({ 'bots.botId': botId }, { $pull: { bots: { botId } } } as never)
  await rows('mexerica_coding_connections').updateMany(
    { ...mine(ids), [`connection.grants.${botId}`]: { $exists: true } },
    {
      $unset: {
        [`connection.grants.${botId}`]: '',
        [`connection.permits.${botId}`]: '',
        [`connection.auto.${botId}`]: '',
      },
      $set: { 'connection.version': randomUUID() },
    },
  )
  await rows('mexerica_coding_connections').updateMany(
    { ...mine(ids), 'connection.overview': botId },
    { $pull: { 'connection.overview': botId } } as never,
  )
  await rows('mexerica_external_bot_bridge').updateMany({ ...mine(ids), ...inBridge }, {
    $pull: { grants: { channel: sessions }, turns: { channel: sessions } },
  } as never)
  await rows('mexerica_bot_sections').updateMany(
    { ...mine(ids), 'sections.sessionIds': { $in: ids.sessionIds } },
    {
      $pull: { 'sections.$[].sessionIds': { $in: ids.sessionIds } },
      $inc: { revision: 1 },
    } as never,
  )
  await rows('mexerica_session_recents').updateMany(
    { 'visits.sessionId': { $in: ids.sessionIds } },
    { $pull: { visits: { sessionId: { $in: ids.sessionIds } } }, $inc: { revision: 1 } } as never,
  )
}

/** The record of an import keeps each Bot whole: its instructions, memories and schedules. */
async function eraseImported({ teamId, userId, sessionIds }: Ids) {
  const imports = rows('agent_bot_imports')
  const found = await imports
    .find({ teamId, userId, 'items.sessionId': { $in: sessionIds } })
    .project<{ _id: ObjectId; items: { key: string; kind: string; sessionId: string }[] }>({
      items: 1,
    })
    .toArray()

  for (const { _id, items } of found)
    for (const { key } of items.filter(
      (item) => item.kind === 'bot' && sessionIds.includes(item.sessionId),
    ))
      await imports.updateOne({ _id }, {
        $pull: { 'manifest.bots': { key }, items: { kind: 'bot', key } },
        $unset: { [`avatars.${key}`]: '' },
      } as never)
  // A group that came along lists the Bots it was made with.
  await imports.updateMany(
    { teamId, userId, 'items.members': { $in: sessionIds } },
    {
      $pull: { 'items.$[].members': { $in: sessionIds } },
      $unset: { 'items.$[led].lead': '' },
    } as never,
    { arrayFilters: [{ 'led.lead': { $in: sessionIds } }] },
  )
}

/** The conversations' rows and the Bot's settings. Their files and triggers go before. */
export async function eraseRows(ids: Ids) {
  const sessions = { $in: ids.sessionIds }

  await rows('mexerica_berga_specialist_receipts').deleteMany({
    ...mine(ids),
    botId: sessions,
  })
  // A held send keeps its attachments past their short life; they go back to it.
  for (const wait of await computerWaits().find({ sessionId: sessions }).toArray())
    await releaseAttachments(wait)
  await unlink(ids)
  await eraseImported(ids)
  for (const sessionId of ids.sessionIds) {
    await purgeConversationTraces(sessionId)
    await purgeConversationAttribution(sessionId)
  }
  // The audit trail keeps its chain of hashes; the readable copy goes.
  await rows('agent_journal').updateMany(
    { sessionId: sessions, contentHot: { $exists: true } },
    { $unset: { contentHot: '' } },
  )
  for (const [name, field] of Object.entries(BY_SESSION))
    await rows(name).deleteMany({ [field]: sessions })
  await rows('mexerica_berga_councils').deleteMany({ ...mine(ids), 'invite.sessionId': sessions })
  for (const [name, field] of Object.entries(BY_BOT))
    await rows(name).deleteMany({ [field]: ids._id })
  // A way of working the person already accepted is theirs, and stays in Methods.
  await rows('mexerica_method_proposals').deleteMany({
    sessionId: sessions,
    state: { $ne: 'applied' },
  })
  const rooms = await privateRooms().find({ botSessionId: sessions }).toArray()

  // The room is what finds its packets again, so it goes last.
  await privatePackets().deleteMany({ roomId: { $in: rooms.map((room) => room.roomId) } })
  await privateRooms().deleteMany({ botSessionId: sessions })
  await rows('mexerica_session_queue_sequences').deleteMany({
    _id: { $in: ids.sessionIds.map((id) => `${ids.userId}:${id}`) as never[] },
  })
  await rows('mexerica_project_placements').deleteMany({
    ...mine(ids),
    ref: { $in: ids.sessionIds.map((id) => `task:${id}`) },
  })
  // Counted under `botId:day`; ';' is the character right after ':'.
  await rows('mexerica_image_usage').deleteMany({
    _id: { $gte: `${ids._id}:`, $lt: `${ids._id};` } as never,
  })
  await rows('mexerica_plugin_instances').deleteMany({ subjectKind: 'bot', subjectId: ids._id })
  // Only a write already on its way when the Bot went could have made one again.
  await agentConversations().deleteMany({ sessionId: sessions })
}

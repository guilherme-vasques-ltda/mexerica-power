import {
  claimLarkEvent,
  deleteLarkChatMapping,
  markLarkEvent,
  upsertLarkChatMapping,
} from '@/lib/lark/agent-bot'
import { getLarkGroup } from '@/lib/lark/destinations'
import { logEvent } from '@/lib/observability'

import type { ResolvedLarkApp } from '@/lib/lark/installations'

// ─── Bot membership events → auto-manage the linked-chat list ─────────────────
export type LarkChatMemberEvent = {
  header?: { event_id?: string }
  event?: { chat_id?: string }
}

const AUTO_LINK_CREATORS = { mention: 'auto:lark-mention', bot_added: 'auto:lark-bot-added' }

/** Links a group the bot is in to the app's team, under the group's current name. */
export async function autoLinkLarkChat(
  app: ResolvedLarkApp,
  chatId: string,
  source: keyof typeof AUTO_LINK_CREATORS,
): Promise<void> {
  const appId = app.binding.appId
  const teamId = app.nuphosTeamId
  const info = await getLarkGroup(app.ctx, chatId).catch(() => null)

  await upsertLarkChatMapping({
    appId,
    chatId,
    teamId,
    createdBy: AUTO_LINK_CREATORS[source],
    ...(info?.name ? { name: info.name } : {}),
  })
  logEvent('info', 'lark.agent.chat_mapping.auto_link', {
    team_id: teamId,
    lark_app_id: appId,
    lark_chat_id: chatId,
    source,
  })
}

export async function handleBotAddedToChat(
  app: ResolvedLarkApp,
  body: LarkChatMemberEvent,
): Promise<void> {
  const appId = app.binding.appId
  const eventId = body.header?.event_id
  const chatId = body.event?.chat_id

  if (!eventId || !chatId) return
  if (!(await claimLarkEvent({ eventId, appId, chatId }))) return
  try {
    // Adding the bot to a group is an explicit action by a team member, so the
    // group is linked automatically — the admin never has to paste a chat id.
    await autoLinkLarkChat(app, chatId, 'bot_added')
    await markLarkEvent(eventId, 'completed')
  } catch (err) {
    await markLarkEvent(eventId, 'failed', err instanceof Error ? err.message : String(err))
    throw err
  }
}

export async function handleBotRemovedFromChat(
  app: ResolvedLarkApp,
  body: LarkChatMemberEvent,
): Promise<void> {
  const appId = app.binding.appId
  const teamId = app.nuphosTeamId
  const eventId = body.header?.event_id
  const chatId = body.event?.chat_id

  if (!eventId || !chatId) return
  if (!(await claimLarkEvent({ eventId, appId, chatId }))) return
  try {
    await deleteLarkChatMapping(appId, chatId, teamId)
    logEvent('info', 'lark.agent.chat_mapping.removed', {
      team_id: teamId,
      lark_app_id: appId,
      lark_chat_id: chatId,
    })
    await markLarkEvent(eventId, 'completed')
  } catch (err) {
    await markLarkEvent(eventId, 'failed', err instanceof Error ? err.message : String(err))
    throw err
  }
}

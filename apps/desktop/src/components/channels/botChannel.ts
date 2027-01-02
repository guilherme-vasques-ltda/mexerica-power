// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import { api } from '../../api'
import { openInApp } from '../../app/workspace/openInApp'
import { t } from '../../i18n'
import { pickAgentAvatar } from '../../lib/agentAvatarChoices'
import { botReader } from '../../lib/agentUnreadSessions'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { announceChatArchived, announceChatUnarchived } from '../../lib/chatArchiveEvents'
import { derivedMexeriquinha } from '../../mexerica/mexeriquinhas'
import { toast } from '../ui/toast'

import { chooseBotChat, openBotChats, readBotChats } from './botChats'
import { markChannel } from './channelKind'
import { listedConversation } from './channelShared'

import type { ChannelAgent } from '../../api'

export { botOfChannel } from './botChats'

/** Whether the viewer owns a chat's Bot: by the chat's agents, or by the sidebar's row
 *  of the Bot when the chat lists no such agent: not loaded yet, or the Bot was removed. */
export function ownsBot(
  teamId: string,
  botId: string | undefined,
  viewerId: string,
  agents: ChannelAgent[] | null,
): boolean {
  const agent = agents?.find((each) => each.sessionId === botId)

  return agent ? agent.ownerId === viewerId : listedConversation(teamId, botId)?.isOwner === true
}

const making = new Map<string, Promise<string>>()

/**
 * Makes a Bot's chat: a new channel with the Bot in it. One at a time per Bot. `noticed`: for a
 * teammate's Bot, the person saw that its owner can read the chat (MEP-207).
 */
export function createBotChannel(
  teamId: string,
  botId: string,
  noticed?: boolean,
): Promise<string> {
  const made =
    making.get(botId) ??
    api.agentCreateChannel(teamId).then(async ({ sessionId }) => {
      markChannel(sessionId)
      try {
        await api.agentAddChannelAgent(sessionId, teamId, botId, noticed)
      } catch (error) {
        // A chat the Bot could not join is an empty channel: file it away again.
        await api.agentSetConversationArchived(sessionId, true, teamId).catch(() => null)
        throw error
      }

      return sessionId
    })

  making.set(botId, made)
  void made.finally(() => making.delete(botId))

  return made
}

/** Every chat the Bot has, archived ones too. */
function listBotChats(teamId: string, botId: string) {
  return readBotChats(
    (cursor) =>
      api.agentListConversations(teamId, {
        scope: 'mine',
        kind: 'channel',
        limit: 100,
        sort: 'activity',
        ...(cursor ? { cursor } : {}),
      }),
    botId,
  )
}

/**
 * A 1:1 chat with a Bot: the open one the viewer already has, else a new one, so asking
 * twice never piles up empty chats.
 */
export async function openChatWithBot(teamId: string, botId: string): Promise<string> {
  const open = (await listBotChats(teamId, botId)).find((chat) => !chat.archivedAt)

  return open?.sessionId ?? createBotChannel(teamId, botId)
}

type BotChat = { chatId: string; archived: boolean }

const opening = new Map<string, Promise<BotChat>>()

/**
 * The Bot's chat, made only when it never had one, so opening a Bot never piles
 * up empty chats. An archived one is only found, never brought back: every chat
 * of a Bot is archived only when the Bot was archived with them (#4203).
 */
function findBotChannel(teamId: string, botId: string): Promise<BotChat> {
  const found =
    opening.get(botId) ??
    listBotChats(teamId, botId).then(
      async (chats) =>
        chooseBotChat(chats) ?? {
          chatId: await createBotChannel(teamId, botId),
          archived: false,
        },
    )

  opening.set(botId, found)
  void found.finally(() => opening.delete(botId)).catch(() => null)

  return found
}

let awaited = 0
const waits = new Set<() => void>()
const waited = (by: number) => {
  awaited += by
  for (const wake of waits) wake()
}

/** True while a Bot's chat is on its way: what is on screen is still another conversation. */
export function useBotChatAwaited() {
  return useSyncExternalStore(
    (wake) => {
      waits.add(wake)

      return () => waits.delete(wake)
    },
    () => awaited > 0,
    () => awaited > 0,
  )
}

/**
 * Opens a Bot from Bots: its chat, made the first time. Only a Bot whose chat
 * is not listed comes here, listed by its own session, so opening it reads that
 * (#5730). A Bot archived since the list was read leaves it, rather than coming back.
 */
export function openBotChannel(
  teamId: string,
  botId: string,
  open: (key: string) => void,
  unavailable?: () => void,
) {
  const read = botReader(botId)

  waited(1)
  void findBotChannel(teamId, botId)
    .finally(() => waited(-1))
    .then(
      ({ chatId, archived }) => {
        if (archived) {
          announceChatArchived({ sessionId: botId, teamId })
          unavailable?.()
        } else {
          open(`agent-session:${chatId}`)
          read()
        }
      },
      (error: unknown) => {
        toast.apiError(t('Failed to open task'), error)
        unavailable?.()
      },
    )
}

/**
 * "Make this a Bot": the face shows at once, the server sets the same one and
 * asks the agent to name itself, and the Bot's chat opens in the focused pane.
 * Making a Bot again is harmless: the server keeps its face and the chat it had opens.
 */
export function makeBot(teamId: string, sessionId: string) {
  return pickAgentAvatar(sessionId, derivedMexeriquinha(sessionId), () =>
    api.agentMakeBot(sessionId, teamId),
  )
    .then(() => findBotChannel(teamId, sessionId))
    .then(async ({ chatId, archived }) => {
      // Made a Bot again after "Turn into a Task": the chat it had comes back.
      if (archived) {
        await api.agentSetConversationArchived(chatId, false, teamId)
        announceChatUnarchived(chatId)
      }
      openInApp(
        pageLocationForNavigation(
          emptyNavigation({ kind: 'team', teamId }, 'team.agent', { agentSessionId: chatId }),
        ).href,
      )
    })
    .catch((err: unknown) =>
      toast.apiError(t('Could not change avatar'), err, {
        fallback: t('Check your connection and try again.'),
      }),
    )
}

/**
 * "Turn into a Task": the face goes, and the server files away the Bot's open
 * chats, which would otherwise stay in Bots under a Task's name; the sidebar
 * hears of each. Making it a Bot again brings back the latest of them.
 */
export function turnIntoTask(teamId: string, sessionId: string) {
  return listBotChats(teamId, sessionId)
    .then((chats) =>
      pickAgentAvatar(sessionId, null, () =>
        api.agentSetConversationAvatar(sessionId, null, teamId),
      ).then(() => {
        for (const chatId of openBotChats(chats))
          announceChatArchived({ sessionId: chatId, teamId })
      }),
    )
    .catch((err: unknown) =>
      toast.apiError(t('Could not change avatar'), err, {
        fallback: t('Check your connection and try again.'),
      }),
    )
}

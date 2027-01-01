// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { channelMentionFields } from '../../shared/mexerica/channel-mentions.ts'
import { DESKTOP_UI_CATALOG } from '../../shared/mexerica/chat-ui-catalog.ts'
import { isMexeriquinha } from '../../src/mexerica/mexeriquinhas.ts'
import { botFaceCapabilities } from '../mexerica/bot-faces.ts'
import { agentAccount, callJson, teamQuery } from './http.ts'

import type {
  GroupBotPauseReceipt,
  GroupBotPauseReview,
} from '../../shared/mexerica/group-bot-pause'
import type { ChannelAgent, ChannelMention } from '../../src/api/agent-types'
import type {
  BotGuestChat,
  BotGuestMessage,
  TeamDirectoryMember,
} from '../../src/api/bot-directory-types'
import type { EntityRef, ResolvedEntityRef } from '../../src/api/entity-ref-types'
import type { ChannelReplyPayload } from '../../shared/mexerica/chat-quote'
import type { FileTransferGroup } from '../../src/types'
import type { SignedIn } from '../account-request.ts'

const at = (sessionId: string) => `/agent/conversations/${encodeURIComponent(sessionId)}`

/**
 * A new channel, private until shared; its people and agents are added after.
 * Without a name, each member sees it called by the others in it.
 */
export async function createChannel(
  teamId: string,
  group?: boolean,
  title?: string,
): Promise<{ sessionId: string }> {
  return callJson('POST', `/agent/channels${teamQuery(teamId)}`, {
    ...(group ? { group } : {}),
    ...(title ? { title } : {}),
  })
}

/** Where a new Bot runs: the runtime a new chat would start on. */
export type NewBot = {
  onboarding?: boolean
  starter?: 'coordinate'
  locale?: string
  title?: string
  avatar?: string
  background?: string
  runtimeId?: string
  agentRuntime?: string
  runtimeLabel?: string
  /** Whether teammates may find the Bot and add it to their chats (#5683). */
  public?: boolean
}

/** "+" on Bots: a Bot with a name and a face, before anyone types. */
export async function createBot(
  teamId: string,
  bot: NewBot = {},
): Promise<{ sessionId: string; title: string; avatar: string; avatarBackground?: string }> {
  const account = await agentAccount()
  const { avatar, ...rest } = bot
  const features = isMexeriquinha(avatar) ? await botFaceCapabilities(account) : null
  const body = features && !features.roleAvatars ? rest : bot

  return callJson(
    'POST',
    `/agent/bots${teamQuery(teamId)}`,
    {
      ...body,
      ...(bot.onboarding && features?.visualOnlyAvatar ? { visualOnlyAvatar: true } : {}),
    },
    undefined,
    account,
  )
}

/** "Make this a Bot": the Task gets its face and is asked to name itself. */
export async function makeBot(sessionId: string, teamId: string): Promise<{ avatar: string }> {
  return callJson('POST', `${at(sessionId)}/bot${teamQuery(teamId)}`, {})
}

export async function listChannelAgents(
  channelId: string,
  teamId: string,
): Promise<{ agents: ChannelAgent[] }> {
  return callJson('GET', `${at(channelId)}/agents${teamQuery(teamId)}`)
}

const groupBotPausePath = (channelId: string, teamId: string, botId: string) =>
  `${at(channelId)}/agents/${encodeURIComponent(botId)}/group-pause${teamQuery(teamId)}`

export function reviewGroupBotPause(
  channelId: string,
  teamId: string,
  botId: string,
): Promise<GroupBotPauseReview> {
  return callJson('GET', groupBotPausePath(channelId, teamId, botId))
}

export async function changeGroupBotPause(
  channelId: string,
  teamId: string,
  botId: string,
  receipt?: GroupBotPauseReceipt,
): Promise<void> {
  await callJson(
    'PATCH',
    groupBotPausePath(channelId, teamId, botId),
    receipt ? { paused: false, receipt } : { paused: true },
  )
}

/** The Bot's checklist in the viewer's own private chat, as the server projects it. */
export async function getBotChatPlan(channelId: string, teamId: string): Promise<unknown> {
  return callJson('GET', `${at(channelId)}/bot-plan${teamQuery(teamId)}`)
}

/** A conversation's last checklist, for whoever reads the conversation. */
export async function getWorkPlan(sessionId: string, teamId: string): Promise<unknown> {
  return callJson('GET', `${at(sessionId)}/work-plan${teamQuery(teamId)}`)
}

/**
 * Its owner adds it, or a teammate while it is public: `ownerReadsNoticed` says the person was
 * shown first that the Bot's owner can read the chat, which the server requires of them (MEP-207).
 */
export async function addChannelAgent(
  channelId: string,
  teamId: string,
  agentSessionId: string,
  ownerReadsNoticed = false,
): Promise<{ agents: ChannelAgent[] }> {
  return callJson('POST', `${at(channelId)}/agents${teamQuery(teamId)}`, {
    sessionId: agentSessionId,
    ...(ownerReadsNoticed ? { ownerReadsNoticed: true } : {}),
  })
}

export async function removeChannelAgent(
  channelId: string,
  teamId: string,
  agentSessionId: string,
): Promise<void> {
  await callJson(
    'DELETE',
    `${at(channelId)}/agents/${encodeURIComponent(agentSessionId)}${teamQuery(teamId)}`,
  )
}

/**
 * `id` makes a resend the same message; `upload` is a finished upload's group;
 * `mentions` are the user ids of the composer's mention chips; `replyTo` is the
 * id of the post it answers.
 */
export async function postChannelMessage(
  channelId: string,
  teamId: string,
  text: string,
  id: string,
  upload?: string,
  mentions?: string[],
  replyTo?: ChannelReplyPayload,
  account?: SignedIn,
): Promise<{ id: string }> {
  return callJson(
    'POST',
    `${at(channelId)}/channel-messages${teamQuery(teamId)}`,
    {
      text,
      id,
      ...(upload ? { upload } : {}),
      ...channelMentionFields(mentions),
      ...(replyTo ? { replyTo } : {}),
      clientCapabilities: {
        turnPause: true,
        uiCatalog: [...DESKTOP_UI_CATALOG],
        chartTypes: ['area', 'bar', 'line', 'pie', 'donut'],
      },
    },
    undefined,
    account,
  )
}

/** A file posted in the channel, with fresh links, for anyone who can read it. */
export async function resolveChannelAttachment(
  channelId: string,
  teamId: string,
  groupId: string,
  account?: SignedIn,
): Promise<FileTransferGroup> {
  return callJson(
    'GET',
    `${at(channelId)}/attachments/${encodeURIComponent(groupId)}${teamQuery(teamId)}`,
    undefined,
    account ? 15_000 : undefined,
    account,
  )
}

/** The Inbox's channel entries: posts that @mention the viewer. */
export async function listChannelMentions(teamId: string): Promise<{ mentions: ChannelMention[] }> {
  return callJson('GET', `/agent/channels/mentions${teamQuery(teamId)}`)
}

export function startBotOnboarding(
  sessionId: string,
  teamId: string,
  channelId: string,
): Promise<{ started: boolean }> {
  return callJson('POST', `${at(sessionId)}/bot-onboarding${teamQuery(teamId)}`, {
    channelId,
  })
}

/** The team's people and the Bots the viewer may bring into a chat: their public ones and the viewer's own (#5683). */
export async function getTeamDirectory(
  teamId: string,
): Promise<{ members: TeamDirectoryMember[] }> {
  // `guests`: this app says who can read the chat before adding a teammate's Bot (MEP-207).
  return callJson('GET', `/agent/team-directory${teamQuery(teamId)}&guests=1`)
}

/** What the objects posts point to are now, for the viewer (#6602). */
export function resolveEntityRefs(
  teamId: string,
  refs: EntityRef[],
): Promise<{ refs: ResolvedEntityRef[] }> {
  return callJson('POST', `/teams/${encodeURIComponent(teamId)}/entity-refs/resolve`, { refs })
}

/** The owner makes a Bot public, or private again. */
export async function setBotPublic(
  sessionId: string,
  teamId: string,
  isPublic: boolean,
): Promise<{ public: boolean }> {
  return callJson('PATCH', `${at(sessionId)}/visibility`, { public: isPublic, teamId })
}

/** The owner lets teammates use a Bot's team MCP servers in what they share, or no longer. */
export async function setTeammatesMcp(
  sessionId: string,
  teamId: string,
  allowed: boolean,
): Promise<{ teammatesMcp: boolean }> {
  return callJson('PATCH', `${at(sessionId)}/visibility`, { teammatesMcp: allowed, teamId })
}

/** The chats teammates brought a Bot into without its owner, for the owner to read (#5683). */
export async function listBotGuestChats(
  botId: string,
  teamId: string,
): Promise<{ chats: BotGuestChat[] }> {
  return callJson('GET', `${at(botId)}/guest-chats${teamQuery(teamId)}`)
}

/** What the Bot saw of one of those chats; read-only. */
export async function readBotGuestChat(
  botId: string,
  chatId: string,
  teamId: string,
): Promise<{ messages: BotGuestMessage[] }> {
  return callJson(
    'GET',
    `${at(botId)}/guest-chats/${encodeURIComponent(chatId)}${teamQuery(teamId)}`,
  )
}

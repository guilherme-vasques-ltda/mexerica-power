// What an answer to a question card leaves in the channel it was asked in.
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { randomUUID } from 'node:crypto'

import { agentConversations, appendConversationMessages, getConversationBySessionId } from './db'
import { conversationParticipantIds } from './db/participants'

import type { AgentConversation } from './db'
import type { InputRequest } from './db/pending-decision'
import type { MessageMetadata } from './message-metadata'
import type { Filter } from 'mongodb'

/** What a person picked or typed: for one question, or per question of a card that asks several. */
export type QuestionAnswer = { choices?: string[]; text?: string; attachments?: string[] }

export type DecisionAnswer = QuestionAnswer & {
  questions?: QuestionAnswer[]
  /** Given in the Inbox, not on the card where it was asked. */
  answeredIn?: 'inbox'
}

/**
 * The owner's one open 1:1 chat with this Bot, the only channel its questions are asked and
 * answered in: a private channel whose only members are the two.
 */
export async function ownerBotChat(botId: string, owner: string): Promise<string | undefined> {
  const chats = await ownerBotChats(botId, owner)

  return chats.length === 1 ? chats[0]!.sessionId : undefined
}

/** Every open 1:1 chat the owner has with this Bot, the last used first. */
export async function ownerBotChats(
  botId: string,
  owner: string,
): Promise<Pick<AgentConversation, 'sessionId'>[]> {
  const chats = await agentConversations()
    .find(privateBotChat(botId, owner), {
      projection: { sessionId: 1, userId: 1, participantIds: 1 },
      sort: { lastActiveAt: -1 },
    })
    .toArray()

  return chats.filter((chat) => conversationParticipantIds(chat).length === 1)
}

function privateBotChat(botId: string, owner: string): Filter<AgentConversation> {
  return {
    userId: owner,
    kind: 'channel',
    group: { $ne: true },
    agentSessionIds: [botId],
    generalAccess: 'none',
    external: { $exists: false },
    archivedAt: { $exists: false },
  }
}

/**
 * The Bot whose open questions this chat shows its viewer: set only on the chat `ownerBotChat`
 * asks them in, named or not, so every client shows a card where its push opens.
 */
export async function questionsBotField(
  chat: Pick<AgentConversation, 'sessionId' | 'kind' | 'userId' | 'agentSessionIds'>,
  viewerId: string,
): Promise<{ questionsBotId?: string }> {
  const bot = chat.agentSessionIds?.length === 1 ? chat.agentSessionIds[0] : undefined

  if (chat.kind !== 'channel' || chat.userId !== viewerId || !bot) return {}
  const owner = (await getConversationBySessionId(bot))?.userId

  return owner === viewerId && (await ownerBotChat(bot, owner)) === chat.sessionId
    ? { questionsBotId: bot }
    : {}
}

/** The person answering, as their posts name them. */
export type Actor = { id: string; displayName: string; avatarURL?: string }

function said({ choices, text, attachments }: QuestionAnswer): string {
  return (
    text?.trim() ||
    choices?.join(', ') ||
    (attachments?.length ? '(files attached)' : '(no answer)')
  )
}

/** Each question the card asked, with what was said to it. */
export function answered(request: InputRequest, answer: DecisionAnswer) {
  const questions = request.questions ?? []

  if (!questions.length) return [{ question: request.question, said: said(answer) }]

  return questions.map((question, index) => ({
    question: question.question,
    said: said(answer.questions?.[index] ?? {}),
  }))
}

/**
 * The answer in the channel the question was asked in: the person's reply to
 * each question, as their own post. Written here, not posted, so it wakes no
 * one: the agent that asked already has it.
 */
export async function recordInChannel(
  asker: AgentConversation,
  request: InputRequest,
  answer: DecisionAnswer,
  actor: Actor,
  teamId: string,
) {
  if (!request.channelId) return
  const sentAt = new Date().toISOString()
  const sender = {
    type: 'user' as const,
    id: actor.id,
    displayName: actor.displayName,
    ...(actor.avatarURL ? { avatarURL: actor.avatarURL } : {}),
  }

  await appendConversationMessages({
    sessionId: request.channelId,
    userId: asker.userId,
    teamId,
    requireConversation: {
      ...privateBotChat(asker.sessionId, asker.userId),
      teamId,
      participantIds: { $not: { $elemMatch: { $ne: asker.userId } } },
    },
    messages: answered(request, answer).map((entry) => ({
      id: randomUUID(),
      role: 'user',
      parts: [{ type: 'text', text: entry.said }],
      metadata: {
        version: 1,
        sender,
        source: 'nuphos',
        sentAt,
        replyTo: { authorName: asker.title || 'Mexerica agent', text: entry.question },
        requestId: request.id,
        ...(answer.answeredIn ? { answeredIn: answer.answeredIn } : {}),
      } satisfies MessageMetadata,
    })),
  })
}

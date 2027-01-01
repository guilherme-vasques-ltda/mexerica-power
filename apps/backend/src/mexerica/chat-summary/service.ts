// "Summarize conversation" (MEP-1965): asked for by a person, about the one conversation on their
// screen, answered by the AI that conversation already runs on in a session with no tools and no
// history. Nothing is stored: not the summary, not in the conversation, not in any memory.
import { getConversationMessages, getReadableConversation } from '@/lib/agent/db'
import { postText } from '@/lib/agent/db/channels'
import { agentConversations, agentMessages, liveAttachment } from '@/lib/agent/db/shared'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logEvent } from '@/lib/observability'
import { answersWithoutTools, ownAiAnswer } from '@/mexerica/own-ai-answer'
import { storedMessageBody } from '@/mexerica/stored-message-text'
import { reserveKeyCheck } from '@/mexerica/voice/key-store'

import { CHAT_SUMMARY_SYSTEM, chatSummaryPrompt, linesToSend, readChatSummary } from './prompt'

import type { SummaryItem, SummaryLine } from './prompt'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

/** Within what the Desktop reads back to reach a message (its last 30, then 5 pages of 30). */
export const SUMMARY_MESSAGES = 150
export const SUMMARIES_PER_DAY = 100
/** Every request counts, also one refused later: reading a conversation is work for the server. */
const TRIES_PER_MINUTE = 6
const DAY_MS = 24 * 60 * 60 * 1000
/** Below the 100 s a proxy in front of the server waits for an answer. */
const TIMEOUT_MS = 75_000
const ANSWER_CHARS = 8000

export type SummaryScope = { userId: string; teamId: string; sessionId: string }
/** `revision` is when the server last wrote the message: every new text of it has another one. */
export type SourceRevision = { messageId: string; revision: string }
export type ChatSummary = {
  items: (Omit<SummaryItem, 'sources'> & { sources: (SourceRevision & { index: number })[] })[]
  /** Older messages, or the end of long ones, were left out. */
  partial: boolean
}

const notFound = () => new AppError(404, 'not_found', 'Conversation not found')
const refusal = (code: string, message: string) =>
  new AppError(409, `chat_summary_${code}`, message)

/** The conversation as this person may read it now; never one of a team they left. */
export async function readableSummaryConversation(
  { userId, teamId, sessionId }: SummaryScope,
  member: (userId: string, teamId: string) => Promise<unknown>,
) {
  if (!(await member(userId, teamId))) return null

  return await getReadableConversation(sessionId, userId, teamId)
}

/** The person's own Bots in a chat, its lead first. A guest reads only part of a chat, so it is left out. */
async function ownBots(chat: AgentConversation, userId: string): Promise<AgentConversation[]> {
  const ids = (chat.agentSessionIds ?? []).filter((id) => !chat.guestAgentIds?.includes(id))
  const bots = await agentConversations()
    .find({
      sessionId: { $in: ids },
      userId,
      teamId: chat.teamId,
      archivedAt: { $exists: false },
    })
    .toArray()
  const rank = ({ sessionId }: AgentConversation) =>
    sessionId === chat.leadAgentSessionId ? -1 : ids.indexOf(sessionId)

  return bots.toSorted((a, b) => rank(a) - rank(b))
}

const connect: NonNullable<Parameters<typeof ownAiAnswer>[1]> = (endpoint) =>
  OpenAbAcpClient.connect({ ...endpoint, callTimeoutMs: 15_000, promptTimeoutMs: TIMEOUT_MS })

/** What the service runs on; tests replace the computer and the AI. */
export const chatSummaryDeps = {
  member: (userId: string, teamId: string): Promise<unknown> => getTeamMembership(userId, teamId),
  messages: (conversation: AgentConversation) =>
    getConversationMessages(conversation.sessionId, conversation.userId, {
      tail: SUMMARY_MESSAGES,
    }),
  ownBots,
  canReply: canReplyIn,
  runtime: resolveConversationChatRuntime,
  mayTry: (userId: string) =>
    reserveKeyCheck(`chat-summary-try:${userId}`, TRIES_PER_MINUTE, 60_000),
  reserve: (userId: string) => reserveKeyCheck(`chat-summary:${userId}`, SUMMARIES_PER_DAY, DAY_MS),
  answer: (question: Parameters<typeof ownAiAnswer>[0]) => ownAiAnswer(question, connect),
}
export type ChatSummaryDeps = typeof chatSummaryDeps

/**
 * The conversation whose AI answers: itself, or in a chat one of the person's own Bots in it. Never a
 * teammate's Bot, a Bot from outside the chat, or an AI the person could not already use here.
 */
export async function answeringSummaryAgent(
  conversation: AgentConversation,
  userId: string,
  deps: ChatSummaryDeps,
): Promise<AgentConversation> {
  const own =
    conversation.kind === 'channel'
      ? await deps.ownBots(conversation, userId)
      : (await deps.canReply(conversation, userId))
        ? [conversation]
        : []
  // One that never ran is placed by its first turn, not by a summary.
  const placed = own.filter(({ agentRuntime, runtimeId }) => agentRuntime && runtimeId)
  const able = placed.find(({ agentRuntime }) => answersWithoutTools(agentRuntime))

  if (able) return able
  throw placed.length > 0
    ? refusal('unsupported', 'The AI of this conversation cannot write summaries')
    : refusal('no_ai', 'None of your AIs runs in this conversation')
}

function lineOf(message: AgentMessage): SummaryLine {
  const metadata = parseMessageMetadata(message.metadata)
  const type = metadata?.sender.type
  const name = metadata?.sender.removed ? undefined : metadata?.sender.displayName.trim()

  return {
    id: message.messageId,
    index: message.index,
    from: (type ? type === 'user' : message.role === 'user') ? 'person' : 'assistant',
    ...(name ? { name } : {}),
    text:
      type === 'system'
        ? ''
        : storedMessageBody(postText(message.parts), message.metadata, { trim: true }),
  }
}

const revisionOf = ({ updatedAt }: Pick<AgentMessage, 'updatedAt'>) => updatedAt.toISOString()

/** The items whose every source is still in the conversation, saying what the AI read. */
function backed(
  items: SummaryItem[],
  read: SummaryLine[],
  now: AgentMessage[],
): ChatSummary['items'] {
  const before = new Map(read.map(({ id, text }) => [id, text]))
  const revisions = new Map(
    now
      .filter((message) => lineOf(message).text === before.get(message.messageId))
      .map((message) => [message.messageId, revisionOf(message)]),
  )

  return items.flatMap((item) => {
    const sources = item.sources.flatMap((source) => {
      const revision = revisions.get(source.messageId)

      return revision === undefined ? [] : [{ ...source, revision }]
    })

    return sources.length === item.sources.length ? [{ ...item, sources }] : []
  })
}

export async function summarizeChat(
  scope: SummaryScope,
  locale: string,
  signal: AbortSignal,
  deps: ChatSummaryDeps = chatSummaryDeps,
): Promise<ChatSummary> {
  const conversation = await readableSummaryConversation(scope, deps.member)

  if (!conversation) throw notFound()
  if (!(await deps.mayTry(scope.userId)))
    throw new AppError(
      429,
      'chat_summary_busy',
      'Too many summaries at once. Try again in a minute',
    )
  const read = (await deps.messages(conversation)).map(lineOf)
  const sent = linesToSend(read)

  if (sent.length === 0) throw refusal('empty', 'This conversation has nothing to summarize yet')
  const source = await answeringSummaryAgent(conversation, scope.userId, deps)
  const { endpoint, runtime } = await deps
    .runtime(scope.teamId, source, { userId: scope.userId, purpose: 'transport' })
    .catch((error: unknown) => {
      if (error instanceof AppError && error.status < 500)
        throw refusal('ai_unavailable', 'The AI of this conversation is not available now')
      throw error
    })

  if (!(await deps.reserve(scope.userId)))
    throw refusal('limit', 'No more summaries can be made today')
  const answer = await deps
    .answer({
      provider: runtime,
      endpoint,
      system: CHAT_SUMMARY_SYSTEM,
      text: chatSummaryPrompt(sent, locale),
      model:
        storedPick(liveAttachment(source) ?? undefined).model ?? source.initialSessionConfig?.model,
      scope: { teamId: scope.teamId, sessionId: source.sessionId },
      payerUserId: scope.userId,
      about: conversation.sessionId,
      maxChars: ANSWER_CHARS,
      timeoutMs: TIMEOUT_MS,
      signal,
    })
    .catch((error: unknown) => {
      // Only the kind of error: its message may quote the conversation.
      logEvent('info', 'mexerica.chat_summary.failed', {
        error: error instanceof Error ? error.name : 'unknown',
      })
    })
  const items = readChatSummary(answer ?? '', sent)

  if (items.length === 0)
    throw new AppError(502, 'chat_summary_failed', 'The summary could not be made')
  // A message may be gone, or the person out of the conversation, since the AI read it.
  const still = await readableSummaryConversation(scope, deps.member)

  if (!still) throw notFound()
  const kept = backed(items, read, await deps.messages(still))

  if (kept.length === 0)
    throw new AppError(502, 'chat_summary_failed', 'The summary could not be made')
  const first = read.find(({ text }) => text)
  const partial =
    (read[0]?.index ?? 0) > 0 || first?.id !== sent[0]?.id || sent.some(({ cut }) => cut)

  return { items: kept, partial }
}

/**
 * Which of these messages this person can still read in the conversation, with the text they had.
 * One that changed, is gone or was never there is left out the same way.
 */
export async function readableSources(
  scope: SummaryScope,
  sources: readonly SourceRevision[],
  member = chatSummaryDeps.member,
): Promise<string[]> {
  const conversation = await readableSummaryConversation(scope, member)

  if (!conversation) throw notFound()
  const found = await agentMessages()
    .find(
      {
        sessionId: conversation.sessionId,
        userId: conversation.userId,
        messageId: { $in: sources.map(({ messageId }) => messageId) },
      },
      { projection: { messageId: 1, updatedAt: 1 } },
    )
    .toArray()
  const now = new Map(found.map((message) => [message.messageId, revisionOf(message)]))

  return sources.flatMap(({ messageId, revision }) =>
    now.get(messageId) === revision ? [messageId] : [],
  )
}

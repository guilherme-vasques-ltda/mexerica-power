// Suggested replies use only an authenticated Bot post in a private chat.
import { getConversationBySessionId } from '@/lib/agent/db'
import { postText } from '@/lib/agent/db/channels'
import { agentMessages } from '@/lib/agent/db/shared'
import { isActiveTeamMember } from '@/lib/agent/devices/team-membership'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { resolveLocalRuntimeEndpoint } from '@/lib/claude-code-preview/local-runtime-catalog'
import { logEvent } from '@/lib/observability'
import { oneToOneChat } from '@/mexerica/one-to-one-chat'
import { ownAiAnswer } from '@/mexerica/own-ai-answer'
import { keyCheckLeft, reserveKeyCheck } from '@/mexerica/voice/key-store'

import { generateReplies } from './generate'
import { listOwnKeyRuntimes } from './pi-keys'
import { samePick } from './preferences'
import { REPLY_CONTEXT_MESSAGES } from './prompt'
import { readPreferences, replySuggestionsOn } from './store'
import { replyStyle } from './style'

import type { ReplyLine } from './prompt'
import type { AgentConversation } from '@/lib/agent/db'
import type { ReplyOrigin } from '@/lib/agent/db/shared'

/** The most one person's own AI is asked in a day (UTC). */
export const REPLY_SUGGESTIONS_PER_DAY = 200
const DAY_MS = 24 * 60 * 60 * 1000
/** A Bot may write several messages in a row: the AI only gets one that is still the newest by then. */
const SETTLE_MS = 600
const OWN_BUTTON = ':codex-followup['

type Ask = { userId: string; channelId: string; messageId: string }
type Bot = AgentConversation & { teamId: string }
type Newest = {
  id: string
  from: ReplyLine['from'] | undefined
  origin?: ReplyOrigin
  sentAt?: string
  lines: ReplyLine[]
}

/**
 * The person's own Bot when this is their one private chat with it and no question of its waits.
 * Only a completed turn may open a new session for suggestions.
 */
async function waitingBot({ userId, channelId }: Ask): Promise<Bot | undefined> {
  const chat = await getConversationBySessionId(channelId)
  const [botId, ...others] = chat?.agentSessionIds ?? []

  if (chat?.kind !== 'channel' || chat.userId !== userId || !botId || others.length > 0) return
  if ((await oneToOneChat(botId, userId)) !== channelId) return
  const bot = await getConversationBySessionId(botId)

  if (
    bot?.userId !== userId ||
    !bot.teamId ||
    bot.teamId !== chat.teamId ||
    chat.archivedAt ||
    bot.archivedAt ||
    bot.claudeCodePreviewContext?.activeTurnKey ||
    bot.inputRequests?.some(({ status }) => status === 'open') ||
    !(await isActiveTeamMember(userId, bot.teamId))
  )
    return

  return { ...bot, teamId: bot.teamId }
}

async function newestOf({ userId, channelId }: Ask): Promise<Newest | undefined> {
  const recent = await agentMessages()
    .find({ sessionId: channelId, userId })
    .sort({ index: -1 })
    .limit(2 * REPLY_CONTEXT_MESSAGES)
    .toArray()
  const read = recent.toReversed().map((message) => {
    const metadata = parseMessageMetadata(message.metadata)
    const type = metadata?.sender.type
    const from: ReplyLine['from'] | undefined =
      type === 'agent' ? 'bot' : type === 'user' ? 'person' : undefined

    return {
      id: message.messageId,
      origin: message.replyOrigin,
      from,
      sentAt: metadata?.sentAt,
      text: postText(message.parts).trim(),
    }
  })
  const last = read.at(-1)

  return (
    last && {
      id: last.id,
      origin: last.origin,
      from: last.from,
      sentAt: last.sentAt,
      lines: read.flatMap(({ from, text }) => (from && text ? [{ from, text }] : [])),
    }
  )
}

const budget = (userId: string) =>
  [`reply-suggestions:${userId}`, REPLY_SUGGESTIONS_PER_DAY, DAY_MS] as const

/** What the service runs on; tests replace the computer and the AI. */
export const replySuggestionDeps = {
  on: replySuggestionsOn,
  settings: readPreferences,
  style: replyStyle,
  bot: waitingBot,
  newest: newestOf,
  runtimes: listOwnKeyRuntimes,
  endpoint: resolveLocalRuntimeEndpoint,
  left: (userId: string) => keyCheckLeft(...budget(userId)),
  reserve: (userId: string) => reserveKeyCheck(...budget(userId)),
  answer: ownAiAnswer,
}

export type ReplySuggestionDeps = typeof replySuggestionDeps

/** What is left of the wait since the Bot's message, never more than the whole of it. */
const settling = (sentAt?: string) =>
  sentAt ? Math.min(SETTLE_MS, Math.max(0, Date.parse(sentAt) + SETTLE_MS - Date.now())) : 0

/** The suggestions, or nothing when the AI was not asked: then a later request may still ask. */
async function write(
  ask: Ask,
  deps: ReplySuggestionDeps,
  bot: Bot,
  settings: Awaited<ReturnType<typeof readPreferences>>,
): Promise<string[] | undefined> {
  const { userId, messageId } = ask
  const { preferences, revision } = settings
  const newest = await deps.newest(ask)
  const origin = newest?.origin

  if (
    newest?.id !== messageId ||
    newest.from !== 'bot' ||
    !newest.lines.length ||
    !origin ||
    origin.managed ||
    origin.botSessionId !== bot.sessionId ||
    !origin.runtimeId ||
    !origin.model ||
    newest.lines.at(-1)?.text.includes(OWN_BUTTON)
  )
    return

  const current = async () => {
    if (!(await deps.on(userId))) return false
    const waiting = await deps.bot(ask)

    if (
      waiting?.teamId !== bot.teamId ||
      waiting.sessionId !== bot.sessionId ||
      (await deps.settings(userId, bot.teamId)).revision !== revision
    )
      return false
    const last = await deps.newest(ask)

    return (
      last?.id === messageId &&
      last.from === 'bot' &&
      last.origin?.botSessionId === bot.sessionId &&
      !last.origin.managed &&
      samePick(last.origin, origin)
    )
  }
  const delay = settling(newest.sentAt)

  if (delay) await Bun.sleep(delay)

  return generateReplies(
    {
      userId,
      teamId: bot.teamId,
      sessionId: bot.sessionId,
      channelId: ask.channelId,
      origin,
      preferences,
      lines: newest.lines,
      current,
    },
    deps,
  )
}

const KEPT = 200
const asked = new Map<string, Promise<string[] | undefined>>()

/**
 * Up to three suggestions for the Bot's newest message; none on any failure, in silence. A second
 * device or window asking about the same message gets the first answer instead of paying again.
 */
export async function suggestReplies(
  ask: Ask,
  deps: ReplySuggestionDeps = replySuggestionDeps,
): Promise<string[]> {
  if (!(await deps.on(ask.userId))) return []
  const bot = await deps.bot(ask)

  if (!bot) return []
  const settings = await deps.settings(ask.userId, bot.teamId)
  const key = JSON.stringify([
    ask.userId,
    bot.teamId,
    ask.channelId,
    ask.messageId,
    settings.revision,
  ])
  let answer = asked.get(key)

  if (!answer) {
    answer = write(ask, deps, bot, settings).catch((error: unknown) => {
      logEvent('info', 'mexerica.reply_suggestions.failed', {
        channel_id: ask.channelId,
        message: error instanceof Error ? error.name : 'unknown',
      })

      return []
    })
    asked.set(key, answer)
    void answer.then((replies) => {
      if (!replies) asked.delete(key)
    })
    const oldest = asked.keys().next().value

    if (asked.size > KEPT && oldest) asked.delete(oldest)
  } else if ((await deps.newest(ask))?.id !== ask.messageId) return []

  return (await answer) ?? []
}

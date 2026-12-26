// Reply suggestions in a person's private chat with their own Bot (MEP-1770), written by an AI the
// person connected with a key on their own computer, never a subscription plan: the Bot's own when it can, else
// another of theirs. Never Mexerica's account, nor a teammate's.
// Asked for by an app that has the chat open, after the Bot's message is already there.
import { getConversationBySessionId } from '@/lib/agent/db'
import { postText } from '@/lib/agent/db/channels'
import { agentMessages, liveAttachment } from '@/lib/agent/db/shared'
import { isActiveTeamMember } from '@/lib/agent/devices/team-membership'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import {
  listOwnLocalRuntimes,
  resolveLocalRuntimeEndpoint,
} from '@/lib/claude-code-preview/local-runtime-catalog'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { logEvent } from '@/lib/observability'
import { oneToOneChat } from '@/mexerica/one-to-one-chat'
import { ownAiAnswer } from '@/mexerica/own-ai-answer'
import { keyCheckLeft, reserveKeyCheck } from '@/mexerica/voice/key-store'

import { usableReplies } from './filter'
import { eligible, supports } from './models'
import { REPLY_CONTEXT_MESSAGES, replyInstructions, replyPrompt } from './prompt'
import { readPreferences, replySuggestionsOn } from './store'
import { replyStyle } from './style'

import type { ReplyLine } from './prompt'
import type { AgentConversation } from '@/lib/agent/db'

/** The most one person's own AI is asked in a day (UTC). */
export const REPLY_SUGGESTIONS_PER_DAY = 200
const DAY_MS = 24 * 60 * 60 * 1000
/** A Bot may write several messages in a row: the AI only gets one that is still the newest by then. */
const SETTLE_MS = 600
const TIMEOUT_MS = 20_000
const ANSWER_CHARS = 2000
const OWN_BUTTON = ':codex-followup['

type Ask = { userId: string; channelId: string; messageId: string }
type Bot = AgentConversation & { teamId: string }
type Newest = {
  id: string
  from: ReplyLine['from'] | undefined
  sentAt?: string
  lines: ReplyLine[]
}

/**
 * The person's own Bot when this is their one private chat with it and no question of its waits.
 * It may still be closing its turn: the app asks then, and shows the answer once the Bot is done.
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
    bot.archivedAt ||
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
    .limit(REPLY_CONTEXT_MESSAGES)
    .toArray()
  const read = recent.toReversed().map((message) => {
    const metadata = parseMessageMetadata(message.metadata)
    const type = metadata?.sender.type
    const from: ReplyLine['from'] | undefined =
      type === 'agent' ? 'bot' : type === 'user' ? 'person' : undefined

    return {
      id: message.messageId,
      from,
      sentAt: metadata?.sentAt,
      text: postText(message.parts).trim(),
    }
  })
  const last = read.at(-1)

  return (
    last && {
      id: last.id,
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
  runtimes: listOwnLocalRuntimes,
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
  const current = async () =>
    (await deps.on(userId)) &&
    (await deps.bot(ask))?.teamId === bot.teamId &&
    (await deps.settings(userId, bot.teamId)).revision === revision &&
    (await deps.newest(ask))?.id === messageId
  const newest = await deps.newest(ask)

  if (newest?.id !== messageId || newest.from !== 'bot' || newest.lines.length === 0) return
  // Buttons the Bot put in its own message are the replies it offers.
  if (newest.lines.at(-1)?.text.includes(OWN_BUTTON)) return
  const able = (await deps.runtimes(bot.teamId, userId)).filter(
    (one) => eligible(one, userId) && one.local.online,
  )
  const botAi = able.find(({ id }) => id === bot.runtimeId)
  // Never spend a different key if an explicitly selected model is unavailable.
  const instance = preferences.selection
    ? able.find((one) => supports(one, preferences.selection))
    : (botAi ?? able[0])

  // With the day spent, not even a session opens on the person's computer.
  if (!instance || !(await deps.left(userId))) return
  const endpoint = await deps.endpoint(bot.teamId, instance.id, userId, 'transport')

  const style = preferences.personalize
    ? await deps.style(userId, bot.teamId, ask.channelId).catch(() => '')
    : ''
  let sent = false
  const answer = await deps.answer({
    provider: instance.provider,
    endpoint,
    system: replyInstructions(preferences.prompt, style),
    text: replyPrompt(newest.lines),
    model:
      preferences.selection?.model ??
      (botAi &&
        (storedPick(liveAttachment(bot) ?? undefined).model ?? bot.initialSessionConfig?.model)),
    scope: { teamId: bot.teamId, sessionId: bot.sessionId },
    // The session opens during the wait; the AI is only asked after it, when all still holds.
    // Last, so only a request that goes to the AI counts toward the day.
    ready: async () => {
      await Bun.sleep(settling(newest.sentAt))
      sent = (await current()) && (await deps.reserve(userId))

      return sent
    },
    maxChars: ANSWER_CHARS,
    timeoutMs: TIMEOUT_MS,
    signal: new AbortController().signal,
  })

  if (!sent) return
  const replies = usableReplies(
    answer,
    newest.lines.map(({ text }) => text),
  )

  // The chat may have moved on, or the switch turned off, while the AI wrote.
  return replies.length && (await current()) ? replies : []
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

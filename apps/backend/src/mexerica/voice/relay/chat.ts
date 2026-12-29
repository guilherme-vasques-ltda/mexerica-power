import { getConversationWithMessages } from '@/lib/agent/db'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { activeRunForSession, conversationTurnInFlight } from '@/lib/agent/run-admission'
import { listPendingPreviewWaits } from '@/lib/claude-code-preview/decision-waiter'

import { partsToText } from '@/routes/mcp/transcript'

import { voiceApp } from './app-side'
import { asksOf } from './asks'
import { followed } from './followed'
import { STOPPED } from './words'

import type { Ask, AsPerson, Outcome, Said } from './ask'

/**
 * How the server reaches the conversation and its Bot during a call, without the app: the same
 * reads, waits and turns the chat and `nuphos_ask` use. Small and injected, so tests use a double.
 */

/**
 * A message the chat took, by the id it was created with. `done` settles when the turn that took
 * it is over, with that id once the turn is known to have run, or null when it is not. `queued` is
 * a message that waits behind a turn already running.
 */
export type Sent = { id: string; done?: Promise<string | null>; queued?: true; closed?: true }

export type ChatBridge = {
  working: () => Promise<boolean>
  /** What waits on the person, first come first asked (asks.ts). */
  asks: () => Promise<Ask[]>
  /** Their answer to one of them, by everything it asked. */
  answer: (key: string, said: Said) => Promise<Outcome>
  /** Null when the chat did not take the message. `over` says when the call ended. */
  send: (text: string, over?: () => boolean) => Promise<Sent | null>
  /** What the Bot answered to a message this call sent, by the message's id; null when nothing. */
  reply: (messageId: string) => Promise<string | null>
  /**
   * What the Bot said on its own since the last look, once its turn is over: the end of work this
   * call's requests started, which reports back later. Null when there is nothing new.
   */
  news: () => Promise<string | null>
}

/** The answer is looked for among this many latest messages. */
const REPLY_TAIL = 30

/**
 * The bridge, checked again before every read and every write: the sign-in must still be live, and
 * the person still in the team, owning the conversation and able to write in it. When that is
 * gone, nothing is read or sent, and `lost` ends the call. Checks asked at once share one look.
 */
export function guarded(
  bridge: ChatBridge,
  mayUse: () => Promise<boolean>,
  lost: () => void,
): ChatBridge {
  let looking: Promise<boolean> | undefined
  const check = () => {
    looking ??= mayUse()
      .catch(() => false)
      .finally(() => {
        looking = undefined
      })

    return looking
  }
  const checked =
    <T extends unknown[], R>(act: (...args: T) => Promise<R>, otherwise: R) =>
    async (...args: T) => {
      if (await check()) return act(...args)
      lost()

      return otherwise
    }

  return {
    working: checked(bridge.working, false),
    asks: checked(bridge.asks, []),
    answer: checked(bridge.answer, 'changed'),
    send: checked(bridge.send, null),
    reply: checked(bridge.reply, null),
    news: checked(bridge.news, null),
  }
}

/** The call a bridge serves: whose, in which conversation, and through which provider. */
export type VoiceCall = {
  id?: string
  userId: string
  sessionId: string
  teamId?: string
  projectId?: string
  provider?: string
  /** The provider's model that speaks in the call. */
  model?: string
  language?: string
  /** What waited before the call is asked in it too. */
  cards?: true
}

/** The real bridge for one person's own conversation, checked when the call opened. */
export function conversationBridge(call: VoiceCall, asPerson: AsPerson): ChatBridge {
  const { userId, sessionId, teamId } = call
  const cards = asksOf(call, asPerson, call.cards ? new Date(0) : undefined)
  /** The run seen at the last look for news, and the last report already told or older than the call's requests. */
  let running: string | undefined
  let reported: string | undefined
  const tail = async () =>
    (await getConversationWithMessages(sessionId, userId, teamId, { tail: REPLY_TAIL }))
      ?.messages ?? []
  const working = async () =>
    conversationTurnInFlight(sessionId) || (await activeRunForSession(userId, sessionId)) !== null
  /** Reports that came before this call asked or answered anything are not news of it. */
  const since = async () => {
    reported ??= lastReport(await tail()) ?? ''
  }
  const busy = async () =>
    (await working()) || (await listPendingPreviewWaits(userId, sessionId)).length > 0

  return {
    working,
    asks: cards.asks,
    answer: async (key, said) => {
      await since()

      return cards.answer(key, said)
    },
    send: async (text, over) => {
      await since()
      const sent = await voiceApp().send(call, text)

      if (!sent?.id) return sent
      const done = followed({ userId, sessionId, messageId: sent.id, busy, history: tail, over })

      return { ...sent, done }
    },
    reply: async (messageId) => replyTo(await tail(), messageId),
    news: async () => {
      if (reported === undefined) return null
      const run = await activeRunForSession(userId, sessionId)
      const ended = running !== undefined && run?.streamId !== running

      running = run?.streamId
      if (!ended) return null
      const messages = await tail()
      const report = lastReport(messages)
      const text = report && report !== reported ? replyTo(messages, report) : null

      if (report && text) reported = report

      return text
    },
  }
}

type Stored = { messageId: string; role: string; parts: unknown[]; metadata?: unknown }

/** What a runtime writes at the end of a turn that was cut off. */
const INTERRUPTED = '*Conversation interrupted*'

/** What the Bot wrote between its tools, apart, and whether it was cut off. */
const textOf = (parts: unknown[]) =>
  parts
    .map((part) => partsToText([part]).replace(INTERRUPTED, `\n\n${STOPPED}`).trim())
    .filter(Boolean)
    .join('\n\n')

/** The Bot's text after this message and before the next one anybody sent. */
export function replyTo(messages: Stored[], messageId: string): string | null {
  const asked = messages.findIndex((message) => message.messageId === messageId)

  if (asked < 0) return null
  const after = messages.slice(asked + 1)
  const next = after.findIndex((message) => message.role === 'user')
  const texts = (next < 0 ? after : after.slice(0, next))
    .filter((message) => message.role === 'assistant')
    .map((message) => textOf(message.parts))
    .filter(Boolean)

  return texts.join('\n\n') || null
}

/** What wakes the Bot with the end of something asked: an answered question, a plugin's work. */
const REPORTERS = new Set(['nuphos:decision', 'mexerica:plugins'])

/** The latest message work reported back with (a Task's end, a delegated request's), if it is one. */
export function lastReport(messages: Stored[]): string | null {
  const last = messages.findLast((message) => message.role === 'user')

  const from = last && parseMessageMetadata(last.metadata)
  const reports =
    from?.source === 'agent.thread' ||
    (from?.source === 'agent.resource' && REPORTERS.has(from.sender.id))

  return last && reports ? last.messageId : null
}

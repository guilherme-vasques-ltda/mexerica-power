// Which conversations are a Bot's topic, and from which of the Bot's chats the person came. Read
// from the detail the panel already loaded (`botTopicOf`), so no conversation is asked for again
// only to learn this; a topic made here is known before its detail arrives.
import { useCallback, useSyncExternalStore } from 'react'

import { botTopicOf } from '../../../shared/mexerica/bot-topics'
import { useOpenedConversation } from '../../lib/openedConversation'

const topicBots = new Map<string, string>()
const origins = new Map<string, string>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function noteTopicOf(sessionId: string, bot: string | undefined) {
  if (topicBots.get(sessionId) === bot) return
  if (bot) topicBots.set(sessionId, bot)
  else topicBots.delete(sessionId)
  for (const listener of listeners) listener()
}

/** The Bot a conversation is a topic of; undefined until its detail loads, and for any other. */
export function useBotTopicOf(sessionId: string | null): string | undefined {
  const opened = useOpenedConversation(sessionId ?? '')
  const made = useSyncExternalStore(
    subscribe,
    useCallback(() => (sessionId ? topicBots.get(sessionId) : undefined), [sessionId]),
  )

  return sessionId ? (botTopicOf(opened) ?? made) : undefined
}

/** The Bot's chat the person was last on, so going back from a topic lands where they came from. */
export function rememberBotOrigin(bot: string, chatId: string) {
  origins.set(bot, chatId)
}

export function botOrigin(bot: string): string | undefined {
  return origins.get(bot)
}

/** Test seam: forget everything noted. */
export function resetBotTopicNotes() {
  topicBots.clear()
  origins.clear()
}

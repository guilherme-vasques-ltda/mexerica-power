// Original clean-room implementation for Mexerica (MEP-898).
import { useEffect, useSyncExternalStore } from 'react'

import { locateChatTarget } from '../../components/agent/panel/chatTarget'
import { openChannelAtPost } from '../../components/channels/postJump'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { messageGoneInChatText } from '../notification-target/texts'

import {
  clearPendingMessageReveal,
  getPendingMessageReveal,
  requestMessageReveal,
  revealAgentConversationMessage,
  subscribeMessageReveal,
} from './messageNavigation'

import type { Tab } from '../../components/agent/panel/model'
import type { MessageRevealTarget } from './messageNavigation'
import type { RefObject } from 'react'

export function dispatchMessageSearchReveal(target: MessageRevealTarget): void {
  requestMessageReveal(target, openChannelAtPost)
}

function locateReveal(root: HTMLElement | null, { messageId, toolCallId }: MessageRevealTarget) {
  if (!root) return false

  return (
    (toolCallId !== undefined && locateChatTarget(root, { toolCallId })) ||
    locateChatTarget(root, { messageId })
  )
}

const SETTLE_MS = 3000

/**
 * Rows off screen have a guessed height until they are painted, so a long way to the message ends
 * beside it: it is centered again each time the scroll stops, unless the person takes over.
 */
function centerOnceStill(root: HTMLElement | null, reveal: MessageRevealTarget): void {
  if (!root) return
  const over = new AbortController()
  const { signal } = over

  for (const taken of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
    window.addEventListener(taken, () => over.abort(), { signal, capture: true, passive: true })
  root.addEventListener('scrollend', () => locateReveal(root, reveal), { signal, capture: true })
  setTimeout(() => over.abort(), SETTLE_MS)
}

/** Its place is loaded and it is not there. One loaded with nothing to show, or newer than what is loaded, is not gone. */
function missing(tab: Tab | undefined, { messageId, messageIndex }: MessageRevealTarget) {
  return (
    tab !== undefined &&
    messageIndex < (tab.historyBaseIndex ?? 0) + tab.messages.length &&
    !tab.messages.some((message) => message.id === messageId)
  )
}

export function useSearchMessageReveal(acc: {
  activeTab: Tab | null | undefined
  tabsRef: RefObject<Tab[]>
  panelRootRef: RefObject<HTMLElement | null>
  loadEarlierMessages: (tabId: string, limit?: number) => Promise<void>
}): void {
  const { activeTab, tabsRef, panelRootRef, loadEarlierMessages } = acc
  const target = useSyncExternalStore(subscribeMessageReveal, getPendingMessageReveal)

  useEffect(() => {
    const currentTarget = target

    if (!currentTarget || currentTarget.conversationKind !== 'agent') return
    if (activeTab?.sessionId !== currentTarget.sessionId) return
    let cancelled = false

    async function run(reveal: MessageRevealTarget) {
      const openTab = () => tabsRef.current.find((tab) => tab.sessionId === reveal.sessionId)
      const outcome = await revealAgentConversationMessage({
        target: reveal,
        // Nobody waits for it once another conversation is on screen.
        getActiveTab: () => (cancelled ? undefined : openTab()),
        loadEarlierMessages,
        locateMessage: () => locateReveal(panelRootRef.current, reveal),
      })

      if (cancelled) return
      if (outcome === 'located') {
        centerOnceStill(panelRootRef.current, reveal)
        clearPendingMessageReveal(reveal.sessionId, reveal.messageId)

        return
      }
      // Transcript DOM may render one tick after tab update; retry briefly.
      for (let attempt = 0; attempt < 12; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 150))
        if (cancelled) return

        if (locateReveal(panelRootRef.current, reveal)) {
          centerOnceStill(panelRootRef.current, reveal)
          clearPendingMessageReveal(reveal.sessionId, reveal.messageId)

          return
        }
      }
      clearPendingMessageReveal(reveal.sessionId, reveal.messageId)
      if (outcome === 'failed')
        toast.error(t("Couldn't load older messages"), t('Check your connection and try again.'))
      else if (missing(openTab(), reveal)) toast.info(messageGoneInChatText())
    }

    void run(currentTarget)

    return () => {
      cancelled = true
    }
  }, [activeTab?.sessionId, activeTab?.id, loadEarlierMessages, panelRootRef, tabsRef, target])
}

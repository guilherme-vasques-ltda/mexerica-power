// Original clean-room implementation for Mexerica (MEP-898).
import { useEffect, useRef, useSyncExternalStore } from 'react'

import { locateChatTarget } from '../../components/agent/panel/chatTarget'
import { openChannelAtPost } from '../../components/channels/postJump'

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

export function useSearchMessageReveal(acc: {
  activeTab: Tab | null | undefined
  tabsRef: RefObject<Tab[]>
  panelRootRef: RefObject<HTMLElement | null>
  loadEarlierMessages: (tabId: string) => Promise<void>
}): void {
  const { activeTab, tabsRef, panelRootRef, loadEarlierMessages } = acc
  const target = useSyncExternalStore(subscribeMessageReveal, getPendingMessageReveal)
  const inFlightRef = useRef<string | null>(null)

  useEffect(() => {
    const currentTarget = target

    if (!currentTarget || currentTarget.conversationKind !== 'agent') return
    if (activeTab?.sessionId !== currentTarget.sessionId) return
    const key = `${currentTarget.sessionId}:${currentTarget.messageId}:${currentTarget.toolCallId ?? ''}`

    if (inFlightRef.current === key) return
    inFlightRef.current = key
    let cancelled = false

    async function run(reveal: MessageRevealTarget) {
      const outcome = await revealAgentConversationMessage({
        target: reveal,
        getActiveTab: () => tabsRef.current.find((tab) => tab.sessionId === reveal.sessionId),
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
    }

    void run(currentTarget).finally(() => {
      if (inFlightRef.current === key) inFlightRef.current = null
    })

    return () => {
      cancelled = true
    }
  }, [activeTab?.sessionId, activeTab?.id, loadEarlierMessages, panelRootRef, tabsRef, target])
}

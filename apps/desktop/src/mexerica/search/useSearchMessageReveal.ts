// Original clean-room implementation for Mexerica (MEP-898).
import { useEffect, useState, useSyncExternalStore } from 'react'

import { locateChatTarget } from '../../components/agent/panel/chatTarget'
import { openChannelAtPost } from '../../components/channels/postJump'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { messageGoneInChatText } from '../notification-target/texts'

import { readHistoryPage } from './historyPage'
import type { SearchHistory } from './historyPage'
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
  teamId?: string
  activeTab: Tab | null | undefined
  tabsRef: RefObject<Tab[]>
  panelRootRef: RefObject<HTMLElement | null>
  loadEarlierMessages: (tabId: string, limit?: number) => Promise<void>
}): SearchHistory | null {
  const [history, setHistory] = useState<SearchHistory | null>(null)
  const { teamId, activeTab, tabsRef, panelRootRef, loadEarlierMessages } = acc
  const target = useSyncExternalStore(subscribeMessageReveal, getPendingMessageReveal)

  const tabId = activeTab?.id
  const sessionId = activeTab?.sessionId

  // A new result in the live tail restores ordinary scroll-up paging.
  const inTail =
    target &&
    target.sessionId === sessionId &&
    target.messageIndex >= (activeTab?.historyBaseIndex ?? 0)

  if (
    history &&
    (inTail ||
      history.teamId !== teamId ||
      history.sessionId !== sessionId ||
      history.tabId !== tabId)
  ) {
    setHistory(null)
  }

  useEffect(() => {
    const currentTarget = target

    if (!currentTarget || currentTarget.conversationKind !== 'agent') return
    if (!tabId || sessionId !== currentTarget.sessionId) return
    let cancelled = false

    async function run(reveal: MessageRevealTarget) {
      const openTab = () =>
        tabsRef.current.find((tab) => tab.id === tabId && tab.sessionId === reveal.sessionId)
      const outcome = await revealAgentConversationMessage({
        target: reveal,
        // Nobody waits for it once another conversation is on screen.
        getActiveTab: () => (cancelled ? undefined : openTab()),
        loadEarlierMessages,
        openWindow: async (request) => {
          const tab = openTab()

          if (!tab) return 'not_found'
          const scope = {
            teamId,
            tabId: tab.id,
            sessionId: tab.sessionId,
            dismiss: () => {
              cancelled = true
              clearPendingMessageReveal(reveal.sessionId, reveal.messageId)
              setHistory(null)
            },
          }

          setHistory(scope)
          try {
            const page = await readHistoryPage(teamId, reveal.sessionId, request)

            if (cancelled || !openTab()) return 'not_found'
            if (!page.messages.some((message) => message.id === reveal.messageId)) {
              setHistory(null)

              return 'not_found'
            }
            setHistory({ ...scope, page })

            return 'shown'
          } catch {
            if (!cancelled) setHistory(null)

            return 'failed'
          }
        },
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
      else if (outcome === 'not_found' && missing(openTab(), reveal))
        toast.info(messageGoneInChatText())
    }

    void run(currentTarget)

    return () => {
      cancelled = true
      setHistory((current) => (current?.page ? current : null))
    }
  }, [sessionId, tabId, teamId, loadEarlierMessages, panelRootRef, tabsRef, target])

  return history
}

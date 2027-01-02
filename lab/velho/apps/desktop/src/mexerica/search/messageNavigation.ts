// Original clean-room implementation for Mexerica (MEP-898).
export type MessageRevealTarget = {
  sessionId: string
  messageId: string
  messageIndex: number
  /** A call of that answer to land on instead, when it is on screen. */
  toolCallId?: string
  conversationKind: 'channel' | 'agent'
}

export type RevealTabState = {
  id: string
  sessionId: string
  historyBaseIndex?: number
  loadingEarlier?: boolean
}

export const MAX_EARLIER_REVEAL_PAGES = 5
/** The most messages one read asks for: a turn can carry megabytes of tool output. */
const REVEAL_READ_LIMIT = 100
/** Messages read above the one searched for, so it does not open at the very top. */
const REVEAL_CONTEXT = 20

let pendingReveal: MessageRevealTarget | null = null
const listeners = new Set<() => void>()

function emitChange(): void {
  for (const listener of listeners) listener()
}

export function subscribeMessageReveal(listener: () => void): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function getPendingMessageReveal(): MessageRevealTarget | null {
  return pendingReveal
}

export function clearPendingMessageReveal(sessionId?: string, messageId?: string): void {
  if (!pendingReveal) return
  if (sessionId && pendingReveal.sessionId !== sessionId) return
  if (messageId && pendingReveal.messageId !== messageId) return
  pendingReveal = null
  emitChange()
}

export function requestMessageReveal(
  target: MessageRevealTarget,
  openChannelPost?: (channelId: string, postId: string) => void,
): void {
  if (target.conversationKind === 'channel') {
    pendingReveal = null
    emitChange()
    openChannelPost?.(target.sessionId, target.messageId)

    return
  }

  pendingReveal = target
  emitChange()
}

/** A loaded page is read back from the tab only after the panel renders it. */
async function pageRendered(getActiveTab: () => RevealTabState | undefined): Promise<void> {
  for (let waited = 0; waited < 5000 && getActiveTab()?.loadingEarlier; waited += 20)
    await new Promise((resolve) => setTimeout(resolve, 20))
}

/** Nearby hits extend the live tail. A distant hit is read independently in one page. */
export async function revealAgentConversationMessage(args: {
  target: MessageRevealTarget
  getActiveTab: () => RevealTabState | undefined
  loadEarlierMessages: (tabId: string, limit: number) => Promise<void>
  openWindow: (page: { before: number; limit: number }) => Promise<'shown' | 'not_found' | 'failed'>
  locateMessage: (messageId: string) => boolean
}): Promise<'located' | 'aborted' | 'shown' | 'not_found' | 'failed'> {
  let readFrom: number | undefined
  let retried = false

  for (;;) {
    const tab = args.getActiveTab()

    if (!tab || tab.sessionId !== args.target.sessionId) return 'aborted'
    if (args.locateMessage(args.target.messageId)) return 'located'

    const baseIndex = tab.historyBaseIndex ?? 0

    if (baseIndex <= 0 || args.target.messageIndex >= baseIndex) return 'not_found'
    const index = args.target.messageIndex

    if (index >= 0 && baseIndex - index > REVEAL_READ_LIMIT) {
      const outcome = await args.openWindow({
        before: index + REVEAL_CONTEXT + 1,
        limit: 2 * REVEAL_CONTEXT + 1,
      })

      return args.getActiveTab()?.id === tab.id ? outcome : 'aborted'
    }
    // Nothing came: once more, then stop.
    if (baseIndex === readFrom) {
      if (retried) return 'failed'
      retried = true
    }
    readFrom = baseIndex
    await args.loadEarlierMessages(
      tab.id,
      Math.min(baseIndex - args.target.messageIndex + REVEAL_CONTEXT, REVEAL_READ_LIMIT),
    )
    await pageRendered(args.getActiveTab)
  }
}

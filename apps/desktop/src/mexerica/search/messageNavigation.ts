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

export async function revealAgentConversationMessage(args: {
  target: MessageRevealTarget
  getActiveTab: () => RevealTabState | undefined
  loadEarlierMessages: (tabId: string) => Promise<void>
  locateMessage: (messageId: string) => boolean
  maxPages?: number
}): Promise<'located' | 'aborted' | 'not_found'> {
  const maxPages = args.maxPages ?? MAX_EARLIER_REVEAL_PAGES

  for (let page = 0; page <= maxPages; page += 1) {
    const tab = args.getActiveTab()

    if (!tab || tab.sessionId !== args.target.sessionId) return 'aborted'
    if (args.locateMessage(args.target.messageId)) return 'located'

    const baseIndex = tab.historyBaseIndex ?? 0

    if (baseIndex <= 0 || args.target.messageIndex >= baseIndex || page >= maxPages) {
      return 'not_found'
    }
    await args.loadEarlierMessages(tab.id)
    await pageRendered(args.getActiveTab)
  }

  return 'not_found'
}

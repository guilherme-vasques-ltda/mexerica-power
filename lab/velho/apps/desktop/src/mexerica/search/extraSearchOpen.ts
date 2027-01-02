// Original clean-room implementation for Mexerica (MEP-898).
import { trackOpened } from '../../components/session-search/searchResultMeta'

import { openFoundPdf } from './foundPdf'
import { openInboxQuestion } from './inboxSearch'
import { dispatchMessageSearchReveal } from './useSearchMessageReveal'

import type { InboxQuestion } from '../../views/inbox/inboxItems'
import type { MessageSearchHit } from '../../../shared/mexerica/message-search'

export function openMessageHit(args: {
  hit: MessageSearchHit
  at: number
  beside: boolean
  query: string
  onOpen: (sessionId: string, beside: boolean) => void
}): void {
  trackOpened(args.hit.matchSource, args.at, 'mouse', args.query)
  if (!args.beside && openFoundPdf(args.hit)) return
  dispatchMessageSearchReveal({
    sessionId: args.hit.sessionId,
    messageId: args.hit.messageId,
    messageIndex: args.hit.messageIndex,
    conversationKind: args.hit.conversationKind,
  })
  args.onOpen(args.hit.sessionId, args.beside)
}

export function openExtraSearchByIndex(args: {
  extraIndex: number
  selectedIndex: number
  teamId: string
  query: string
  beside: boolean
  inbox: readonly InboxQuestion[]
  messageHits: readonly MessageSearchHit[]
  onOpen: (sessionId: string, beside: boolean) => void
  onCommand: (id: string) => void
}): boolean {
  if (args.extraIndex < 0) return false
  if (args.extraIndex < args.inbox.length) {
    const question = args.inbox[args.extraIndex]

    if (!question) return false
    trackOpened('inbox', args.selectedIndex, 'keyboard', args.query)
    openInboxQuestion(args.teamId, question, args.onCommand)

    return true
  }
  const hit = args.messageHits[args.extraIndex - args.inbox.length]

  if (!hit) return false
  trackOpened(hit.matchSource, args.selectedIndex, 'keyboard', args.query)
  if (!args.beside && openFoundPdf(hit)) return true
  dispatchMessageSearchReveal({
    sessionId: hit.sessionId,
    messageId: hit.messageId,
    messageIndex: hit.messageIndex,
    conversationKind: hit.conversationKind,
  })
  args.onOpen(hit.sessionId, args.beside)

  return true
}

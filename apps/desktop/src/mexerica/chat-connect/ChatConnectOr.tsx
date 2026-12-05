import { useContext } from 'react'

import {
  CardConversationContext,
  ConnectCardContext,
} from '../../components/agent/panel/connectCardContext'
import { matchInputRequest } from '../../components/agent/panel/replyTarget'
import { useCatalogCapabilities, useCatalogServices } from '../composio/use-catalog'

import { ChatConnectCard } from './ChatConnectCard'
import { chatConnectReady, parseChatConnectCard } from './contract'

import type { DecisionCardRef } from '../../components/agent/panel/replyTarget'
import type { ReactNode } from 'react'

/**
 * Draws the Mexerica Plugins card where the open request this card asked is one (as the server
 * keeps it, so a card rebuilt for the Inbox draws it too), the server answers it (version 2) and
 * the service is in the catalog. Any other case, or once the card is no longer open, shows
 * `fallback`: the plain question an older app draws. The answer names the open request's own id.
 */
export function ChatConnectOr({
  card,
  teamId,
  open,
  fallback,
}: {
  card: DecisionCardRef & { question: string }
  teamId: string | undefined
  open: boolean
  fallback: ReactNode
}) {
  const openQuestions = useContext(ConnectCardContext)?.openQuestions
  const request = open && openQuestions ? matchInputRequest(card, openQuestions) : undefined
  const asked = request
    ? parseChatConnectCard({ category: 'preference', mexericaConnect: request.mexericaConnect })
    : null

  if (!request || !asked?.service || !teamId) return <>{fallback}</>

  return (
    <CatalogCard
      teamId={teamId}
      requestId={request.id}
      question={card.question}
      slug={asked.service}
      fallback={fallback}
    />
  )
}

function CatalogCard({
  teamId,
  requestId,
  question,
  slug,
  fallback,
}: {
  teamId: string
  requestId: string
  question: string
  slug: string
  fallback: ReactNode
}) {
  const ready = chatConnectReady(useCatalogCapabilities(teamId))
  const conversation = useContext(CardConversationContext)
  const service = useCatalogServices(teamId, slug, undefined).data?.items.find(
    (row) => row.slug === slug,
  )

  if (!ready || !service || conversation?.teamId !== teamId) return <>{fallback}</>

  return (
    <ChatConnectCard teamId={teamId} requestId={requestId} question={question} service={service} />
  )
}

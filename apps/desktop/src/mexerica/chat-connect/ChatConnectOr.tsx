import { useContext } from 'react'

import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { useCatalogCapabilities, useCatalogServices } from '../composio/use-catalog'

import { ChatConnectCard } from './ChatConnectCard'
import { chatConnectReady, parseChatConnectCard } from './contract'

import type { ReactNode } from 'react'

/**
 * Draws the Mexerica Plugins card where the question asks for one, the server answers it (version 2)
 * and the service is in the catalog; any other case, or once the card is no longer open, shows
 * `fallback`: the plain question an older app draws.
 */
export function ChatConnectOr({
  input,
  teamId,
  requestId,
  question,
  open,
  fallback,
}: {
  input: unknown
  teamId: string | undefined
  requestId: string
  question: string
  open: boolean
  fallback: ReactNode
}) {
  const card = parseChatConnectCard(input)

  if (!card?.service || !teamId || !open) return <>{fallback}</>

  return (
    <CatalogCard
      teamId={teamId}
      requestId={requestId}
      question={question}
      slug={card.service}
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

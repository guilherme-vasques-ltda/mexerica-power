import { useContext } from 'react'

import {
  CardConversationContext,
  ConnectCardContext,
} from '../../components/agent/panel/connectCardContext'
import { parseCloudKeys } from '../../../shared/mexerica/cloud-keys'
import { ChatSettingsOr } from '../chat-settings/ChatSettingsCard'
import { parseChatSettingsCard } from '../chat-settings/contract'
import { CloudKeysCard } from '../cloud-keys/CloudKeysCard'
import { catalogStartRoute } from '../composio/contract'
import { useCatalogCapabilities, useCatalogServices } from '../composio/use-catalog'

import { ChatConnectCard } from './ChatConnectCard'
import { ChatConnectMcpCard } from './ChatConnectMcpCard'
import { chatConnectMcpReady, chatConnectReady, parseChatConnectCard } from './contract'
import { openRequest } from './open-request'

import type { DecisionCardRef } from '../../components/agent/panel/replyTarget'
import type { ReactNode } from 'react'

/**
 * Draws the Mexerica Plugins card, the settings authorization card or the cloud keys card, where the open request this card asked is one (as the server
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
  const ctx = useContext(ConnectCardContext)
  const openQuestions = ctx?.openQuestions
  const request = open && openQuestions ? openRequest(card, openQuestions) : undefined
  const asked = request
    ? parseChatConnectCard({ category: 'preference', mexericaConnect: request.mexericaConnect })
    : null
  const settings = request
    ? parseChatSettingsCard({ category: 'preference', mexericaSettings: request.mexericaSettings })
    : null

  const cloudKeys = request ? parseCloudKeys(request.cloudKeys) : null

  if (request && cloudKeys)
    return (
      <CloudKeysCard
        teamId={teamId}
        requestId={request.id}
        ask={cloudKeys}
        onWithout={() => ctx?.answer?.({ choices: request.options?.slice(0, 1) }, card)}
      />
    )
  if (request && settings)
    return (
      <ChatSettingsOr
        proposalId={settings.proposalId}
        requestId={request.id}
        question={card.question}
        fallback={fallback}
      />
    )

  if (!request || !asked || !teamId) return <>{fallback}</>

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
  slug: string | undefined
  fallback: ReactNode
}) {
  const capabilities = useCatalogCapabilities(teamId)
  const conversation = useContext(CardConversationContext)
  const service = useCatalogServices(teamId, slug ?? '', undefined, Boolean(slug)).data?.items.find(
    (row) => row.slug === slug,
  )

  if (!chatConnectReady(capabilities) || conversation?.teamId !== teamId) return <>{fallback}</>
  // Nothing found in the catalog: the person's own MCP server, once the server selects it for Bots.
  if (!slug) {
    if (!chatConnectMcpReady(capabilities)) return <>{fallback}</>

    return <ChatConnectMcpCard teamId={teamId} requestId={requestId} question={question} />
  }
  // A service with its own steps (a project, a personal key) keeps them on its settings page.
  if (catalogStartRoute(slug, capabilities) !== 'start' || !service) return <>{fallback}</>

  return (
    <ChatConnectCard teamId={teamId} requestId={requestId} question={question} service={service} />
  )
}

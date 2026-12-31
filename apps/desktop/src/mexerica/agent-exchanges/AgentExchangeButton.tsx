import { useQuery } from '@tanstack/react-query'
import { ArrowLeftRight } from 'lucide-react'
import { useContext, useState } from 'react'

import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { toAbsoluteAtlasUrl } from '../../lib/webBaseUrl'

import { dispatchMessageSearchReveal } from '../search/useSearchMessageReveal'

import { AgentExchangeDialog } from './AgentExchangeDialog'

import type { OpenLink } from '../../components/agent/panel/LocalUrlChip'

/**
 * Beside a card of a message to or from another conversation: opens what the two sent each
 * other. Absent on a server without the view.
 */
export function AgentExchangeButton({
  peerId,
  onOpenLink,
}: {
  peerId: string
  onOpenLink?: OpenLink | ((href: string) => boolean)
}) {
  const conversation = useContext(CardConversationContext)
  const [open, setOpen] = useState(false)
  const teamId = conversation?.teamId ?? ''
  const { data: available } = useQuery(
    {
      queryKey: queryKeys.agentExchanges(teamId),
      queryFn: () => window.api.mexericaAgentExchangesAvailable(teamId),
      enabled: Boolean(teamId && peerId),
      retry: false,
      staleTime: 5 * 60_000,
    },
    queryClient,
  )

  if (!conversation || !available || !onOpenLink || peerId === conversation.sessionId) return null

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex size-6 shrink-0 items-center justify-center rounded text-tertiary hover:bg-state-hover hover:text-secondary"
        title={t('See messages')}
        aria-label={t('See messages')}
        aria-haspopup="dialog"
      >
        <ArrowLeftRight aria-hidden className="size-3.5" />
      </button>
      {open && (
        <AgentExchangeDialog
          teamId={teamId}
          sessionId={conversation.sessionId}
          peerId={peerId}
          onClose={() => setOpen(false)}
          onOpen={(entry) => {
            setOpen(false)
            onOpenLink(toAbsoluteAtlasUrl(`/teams/${teamId}/agent/${entry.at.sessionId}`), false)
            // Loads earlier pages of the conversation until the message is there.
            dispatchMessageSearchReveal({
              sessionId: entry.at.sessionId,
              messageId: entry.at.messageId,
              messageIndex: entry.at.index,
              conversationKind: 'agent',
            })
          }}
        />
      )}
    </>
  )
}

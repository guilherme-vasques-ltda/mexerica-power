import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { useEffect, useRef } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { AgentExchange, AgentExchangeEntry } from '../../../shared/mexerica/agent-exchanges'

const STATE = {
  delivered: { label: () => t('Delivered'), tone: 'text-success' },
  undelivered: { label: () => t('Not delivered'), tone: 'text-error' },
  unconfirmed: { label: () => t('Delivery unconfirmed'), tone: 'text-secondary' },
}

function Entry({
  entry,
  sessionId,
  peerName,
  first,
  onOpen,
}: {
  entry: AgentExchangeEntry
  sessionId: string
  peerName: string
  /** The first message proven to have arrived: the list opens there. */
  first: boolean
  onOpen: (entry: AgentExchangeEntry) => void
}) {
  const ref = useRef<HTMLLIElement>(null)
  const state = STATE[entry.state]

  useEffect(() => {
    if (first) ref.current?.scrollIntoView({ block: 'start' })
  }, [first])

  return (
    <li ref={ref} className="rounded-lg border border-line-control px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-2 text-[12px] leading-5 text-tertiary">
        <span className="font-medium text-secondary">
          {entry.from === sessionId
            ? t('Sent from this conversation')
            : t('Received in this conversation')}
        </span>
        <time dateTime={entry.sentAt}>{new Date(entry.sentAt).toLocaleString(locale)}</time>
        <span className={clsx('ms-auto', state.tone)}>{state.label()}</span>
      </div>
      <p className="whitespace-pre-wrap break-words text-[13px] text-main">
        {entry.text || t('This message was removed.')}
      </p>
      <Button
        variant="ghost"
        size="xs"
        aria-label={`${t('Open in the conversation')}: ${peerName}, ${new Date(entry.sentAt).toLocaleString(locale)}`}
        onClick={() => onOpen(entry)}
      >
        {t('Open in the conversation')}
      </Button>
    </li>
  )
}

/** The messages two conversations sent each other, and nothing else from either. */
export function AgentExchangeDialog({
  teamId,
  sessionId,
  peerId,
  onClose,
  onOpen,
}: {
  teamId: string
  sessionId: string
  peerId: string
  onClose: () => void
  onOpen: (entry: AgentExchangeEntry) => void
}) {
  const query = useQuery(
    {
      queryKey: queryKeys.agentExchange(teamId, sessionId, peerId),
      queryFn: (): Promise<AgentExchange | null> =>
        window.api.mexericaAgentExchange(teamId, sessionId, peerId),
      // Access is asked again each time the view opens.
      staleTime: 0,
      gcTime: 0,
    },
    queryClient,
  )
  const exchange = query.data
  const peerName = exchange?.conversations.find((c) => c.sessionId === peerId)?.title || t('Agent')
  const first = exchange?.entries.find((entry) => entry.state === 'delivered')

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Messages between Agents')}
      description={exchange ? peerName : undefined}
      width={560}
    >
      <div className="px-6 pb-5">
        {query.isPending ? (
          <p className="text-[13px] text-secondary">{t('Loading…')}</p>
        ) : query.isError ? (
          <div className="flex items-center gap-2 text-[13px] text-secondary">
            <span>{t('Could not load the messages.')}</span>
            <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
              {t('Try again')}
            </Button>
          </div>
        ) : !exchange ? (
          <p className="text-[13px] text-secondary">{t('This exchange is not available.')}</p>
        ) : exchange.entries.length === 0 ? (
          <p className="text-[13px] text-secondary">{t('No messages between them yet.')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {exchange.entries.map((entry) => (
              <Entry
                key={`${entry.to}:${entry.messageId}`}
                entry={entry}
                sessionId={sessionId}
                peerName={peerName}
                first={entry === first}
                onOpen={onOpen}
              />
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}

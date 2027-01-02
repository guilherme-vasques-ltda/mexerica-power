import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { clockLabel, useClockPresentation } from '../clock-format/preference'

import { triggerItemsQuery, useItemAgain } from './queries'
import { TriggerQuoteDialog } from './TriggerQuoteDialog'
import { useTriggerQuote } from './useTriggerQuote'

import type { AgentTriggerItem, AgentTriggerItems } from '../../api/agent-trigger-types'

const dateTime = { dateStyle: 'medium', timeStyle: 'short' } as const

const pending = (item: AgentTriggerItem) =>
  item.status !== 'handled' ||
  item.jobPhase === 'working' ||
  (item.quote && item.quote.status !== 'delivered')

const completed = (item: AgentTriggerItem) => item.jobPhase === 'completed' && !pending(item)

/** "3 new, 1 redone, 12 already handled": what never happened is left out, except when nothing did. */
function runSummary(run: NonNullable<AgentTriggerItems['lastRun']>): string {
  const parts = [
    ...(run.new ? [t('{count} new|automation items', { count: run.new })] : []),
    ...(run.redone ? [t('{count} redone|automation items', { count: run.redone })] : []),
    ...(run.already ? [t('{count} already handled|automation items', { count: run.already })] : []),
    ...(run.failed ? [t('{count} failed|automation items', { count: run.failed })] : []),
    ...(run.left ? [t('{count} left for the next run|automation items', { count: run.left })] : []),
  ]

  return parts.join(' · ')
}

function statusLine(item: AgentTriggerItem): string {
  switch (item.status) {
    case 'again':
      return t('Will be handled again when a run finds it')
    case 'waiting':
      return t('Waiting for the next run')
    case 'failed':
      return t('The job failed')
    case 'handled':
      if (item.jobPhase === 'completed') return t('Job completed|quote')
      if (item.jobPhase === 'working') return t('Job in progress|quote')

      return item.handledAt
        ? t('Job opened {when}', { when: clockLabel(item.handledAt, dateTime) })
        : t('Opening the job…')
  }
}

function quoteLine(quote: NonNullable<AgentTriggerItem['quote']>) {
  switch (quote.status) {
    case 'pending':
      return t('Waiting|quote')
    case 'missing':
      return t('Quote missing')
    case 'unconfirmed':
      return t('Unconfirmed|quote')
    case 'delivered':
      return t('Delivered|quote')
  }
}

function ItemRow({
  item,
  busy,
  onAgain,
  onOpen,
  onQuote,
  openingQuote,
}: {
  item: AgentTriggerItem
  busy: boolean
  onAgain: (again: boolean) => void
  onOpen?: (sessionId: string) => void
  openingQuote: boolean
  onQuote: (itemId: string, versionId: string) => void
}) {
  const { job, quote } = item
  const title = job?.title || item.key
  const quoteTone =
    quote?.status === 'delivered'
      ? 'text-status-success'
      : quote?.status === 'missing'
        ? 'text-status-warning'
        : undefined
  const needsCheck = quote?.status === 'missing' || quote?.status === 'unconfirmed'
  const again = item.status !== 'again'

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <div className="min-w-0 flex-1 basis-48">
        <p className="truncate text-sm text-primary" title={title}>
          <bdi>{title}</bdi>
        </p>
        <p className="break-words text-xs text-secondary">
          {statusLine(item)}
          {job?.title && (
            <>
              {' · '}
              <bdi>{item.key}</bdi>
            </>
          )}
        </p>
        {quote && (
          <p className="mt-1 break-words text-xs text-secondary">
            {t('Quote|quote')} · <span className={quoteTone}>{quoteLine(quote)}</span>
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-1">
        {quote?.status === 'delivered' && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="text-link"
            aria-busy={openingQuote || undefined}
            aria-label={t('Open quote for {item}', { item: item.key })}
            onClick={() => onQuote(item.id, quote.versionId)}
          >
            {openingQuote ? t('Loading…') : t('Open quote')}
          </Button>
        )}
        {job && onOpen && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={
              needsCheck
                ? `${t('Check job')} · ${item.key}`
                : t('Open the job of {item}', { item: title })
            }
            onClick={() => onOpen(job.sessionId)}
          >
            {needsCheck ? t('Check job') : t('Open')}
          </Button>
        )}
        {item.status !== 'waiting' && (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={busy}
            aria-label={
              again
                ? t('Handle {item} again', { item: title })
                : t('Do not handle {item} again', { item: title })
            }
            onClick={() => onAgain(again)}
          >
            {again ? t('Handle again') : t('Undo')}
          </Button>
        )}
      </div>
    </li>
  )
}

type Props = {
  teamId: string
  triggerId: string
  onOpenConversation?: (sessionId: string) => void
  filterable?: boolean
}

/** What the latest run did, and each item this automation follows (MEP-1783). */
export function TriggerItemsList(props: Props) {
  const userId = useCurrentUser()?.id

  if (!userId) return null

  return (
    <ItemQuery
      key={JSON.stringify([props.teamId, props.triggerId, userId])}
      userId={userId}
      {...props}
    />
  )
}

function ItemQuery({ teamId, triggerId, userId, ...list }: Props & { userId: string }) {
  const { data, isError, isFetchedAfterMount, refetch } = useQuery(
    triggerItemsQuery(teamId, triggerId, userId),
  )

  if (isError)
    return (
      <div role="status" className="flex flex-wrap items-center gap-2 text-xs text-secondary">
        <span>{t('Could not load the items')}</span>
        <Button type="button" variant="secondary" size="xs" onClick={() => void refetch()}>
          {t('Try again')}
        </Button>
      </div>
    )
  if (!data || !isFetchedAfterMount)
    return (
      <p role="status" className="text-xs text-secondary">
        {t('Loading…')}
      </p>
    )

  return <ItemResults data={data} teamId={teamId} triggerId={triggerId} userId={userId} {...list} />
}

function ItemResults({
  data,
  teamId,
  triggerId,
  userId,
  onOpenConversation,
  filterable,
}: Props & { userId: string; data: AgentTriggerItems }) {
  useClockPresentation()
  const [filter, setFilter] = useState('all')
  const again = useItemAgain(teamId, triggerId, userId)
  const quote = useTriggerQuote(teamId, triggerId, userId)
  const pendingItems = data.items.filter(pending)
  const completedItems = data.items.filter(completed)
  const items =
    filter === 'pending' ? pendingItems : filter === 'completed' ? completedItems : data.items
  const run = data.lastRun

  if (!data.items.length)
    return (
      <p className="text-xs text-secondary">
        {t('No items yet. They appear here after a run finds some.')}
      </p>
    )

  return (
    <div className="space-y-1">
      {run && (
        <div className="text-xs leading-5 text-secondary">
          <p>
            {t('Last run')} · <time dateTime={run.at}>{clockLabel(run.at, dateTime)}</time>
          </p>
          <p>{runSummary(run)}</p>
        </div>
      )}
      {filterable && (
        <AppSelect
          size="sm"
          className="py-2"
          ariaLabel={t('Filter results')}
          value={filter}
          onValueChange={setFilter}
          options={[
            { value: 'all', label: t('All') },
            {
              value: 'pending',
              label: t('Pending items ({count})', { count: pendingItems.length }),
            },
            {
              value: 'completed',
              label: t('Completed jobs ({count})', { count: completedItems.length }),
            },
          ]}
        />
      )}
      {items.length ? (
        <ul
          aria-label={t('Items of this automation')}
          className="max-h-56 divide-y divide-line-control overflow-y-auto border-y border-line-control"
        >
          {items.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              busy={again.isPending}
              onAgain={(next) => again.mutate({ itemId: item.id, again: next })}
              onOpen={onOpenConversation}
              openingQuote={quote.opening === item.id}
              onQuote={(id, version) => void quote.open(id, version)}
            />
          ))}
        </ul>
      ) : (
        <p role="status" className="text-xs text-secondary">
          {t('No results')}
        </p>
      )}
      <TriggerQuoteDialog quote={quote.quote} onClose={quote.close} />
      {data.total > data.items.length && (
        <p className="text-xs text-secondary">
          {t('Showing the latest {count} of {total} items.', {
            count: data.items.length,
            total: data.total,
          })}
        </p>
      )}
    </div>
  )
}

import { useQuery } from '@tanstack/react-query'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'

import { triggerItemsQuery, useItemAgain } from './queries'

import type { AgentTriggerItem, AgentTriggerItems } from '../../api/agent-trigger-types'

const dateTime = { dateStyle: 'medium', timeStyle: 'short' } as const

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
      return item.handledAt
        ? t('Job opened {when}', { when: clockLabel(item.handledAt, dateTime) })
        : t('Opening the job…')
  }
}

function ItemRow({
  item,
  busy,
  onAgain,
  onOpen,
}: {
  item: AgentTriggerItem
  busy: boolean
  onAgain: (again: boolean) => void
  onOpen?: (sessionId: string) => void
}) {
  const { job } = item
  const title = job?.title || item.key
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
      </div>
      <div className="flex shrink-0 gap-1">
        {job && onOpen && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t('Open the job of {item}', { item: title })}
            onClick={() => onOpen(job.sessionId)}
          >
            {t('Open')}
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

/** What the latest run did, and each item this automation follows (MEP-1783). */
export function TriggerItemsList({
  teamId,
  triggerId,
  onOpenConversation,
}: {
  teamId: string
  triggerId: string
  onOpenConversation?: (sessionId: string) => void
}) {
  const { data, isError, refetch } = useQuery(triggerItemsQuery(teamId, triggerId))
  const again = useItemAgain(teamId, triggerId)

  if (!data)
    return isError ? (
      <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
        <span>{t('Could not load the items')}</span>
        <Button type="button" variant="secondary" size="xs" onClick={() => void refetch()}>
          {t('Try again')}
        </Button>
      </div>
    ) : (
      <p role="status" className="text-xs text-secondary">
        {t('Loading…')}
      </p>
    )
  if (!data.items.length)
    return (
      <p className="text-xs text-secondary">
        {t('No items yet. They appear here after a run finds some.')}
      </p>
    )

  return (
    <div className="space-y-1">
      {data.lastRun && (
        <p className="text-xs text-secondary">
          {t('Last run')}: {runSummary(data.lastRun)}
        </p>
      )}
      <ul
        aria-label={t('Items of this automation')}
        className="max-h-56 divide-y divide-line-control overflow-y-auto border-y border-line-control"
      >
        {data.items.map((item) => (
          <ItemRow
            key={item.id}
            item={item}
            busy={again.isPending}
            onAgain={(next) => again.mutate({ itemId: item.id, again: next })}
            onOpen={onOpenConversation}
          />
        ))}
      </ul>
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

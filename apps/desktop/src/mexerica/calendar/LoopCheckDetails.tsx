// Loops (MEP-994): the detail of a loop's next check on the grid, with pause and remove.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Pause, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { zoneLabel } from '../../views/triggers/cronTime'
import { actOnLoop } from '../loops/client'
import { loopKeys } from '../loops/queries'

import { dayFormat, loopCheckLabel } from './calendarData'

import type { LoopAction } from '../loops/client'
import type { LoopOccurrence } from './calendarLoops'

const timeFormat = new Intl.DateTimeFormat(locale, {
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'shortOffset',
})
const when = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })

export function LoopCheckDetails({
  row,
  teamId,
  userId,
  timeZone,
  bot,
  onOpenConversation,
  onDone,
}: {
  row: LoopOccurrence
  teamId: string
  userId: string
  timeZone: string
  bot?: string
  onOpenConversation: (sessionId: string) => void
  onDone: () => void
}) {
  const client = useQueryClient()
  const [removing, setRemoving] = useState(false)
  const act = useMutation({
    mutationFn: (kind: LoopAction) => actOnLoop(teamId, kind, row.loop.id),
    onSuccess: onDone,
    onError: (error) => toast.apiError(t('Could not change the loop'), error),
    onSettled: () => client.invalidateQueries({ queryKey: loopKeys.list(teamId, userId) }),
  })
  const { loop } = row

  return (
    <div className="space-y-3 px-4 pb-4 pt-3 text-sm text-secondary">
      <p>
        <time dateTime={row.start.toISOString()}>
          {dayFormat.format(row.start)} · {timeFormat.format(row.start)}
        </time>{' '}
        · {zoneLabel(timeZone, row.start)}
      </p>
      <p>{loopCheckLabel(row)}</p>
      {loop.forgotten && (
        <p className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-xs text-warning">
          <AlertTriangle aria-hidden className="size-3" />
          {t('Possibly forgotten')}
        </p>
      )}
      <p className="whitespace-pre-wrap break-words">{loop.check}</p>
      <p>
        {t('Until')}: {when.format(new Date(loop.deadlineAt))}
      </p>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          variant="secondary"
          size="sm"
          disabled={act.isPending}
          onClick={() => act.mutate('pauseLoop')}
        >
          <Pause aria-hidden className="size-3.5" />
          {t('Pause')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={act.isPending}
          onClick={() => setRemoving(true)}
        >
          <Trash2 aria-hidden className="size-3.5" />
          {t('Remove')}
        </Button>
        <a
          className="ml-auto inline-block max-w-full break-words rounded-sm text-primary underline focus-visible:ring-2 focus-visible:ring-line-focus"
          href={`/teams/${encodeURIComponent(teamId)}/agent/${encodeURIComponent(loop.sessionId)}`}
          onClick={(event) => {
            event.preventDefault()
            onOpenConversation(loop.sessionId)
          }}
        >
          {t('Open')}: {bot ?? t('Bot')}
        </a>
      </div>
      <ConfirmDialog
        open={removing}
        title={t('Remove this loop?')}
        description={t('The Bot stops checking it. This cannot be undone.')}
        confirmLabel={t('Remove')}
        destructive
        onConfirm={() => {
          setRemoving(false)
          act.mutate('removeLoop')
        }}
        onClose={() => setRemoving(false)}
      />
    </div>
  )
}

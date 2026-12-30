import { t } from '../../i18n'
import { showBotTrigger } from '../../lib/botDetailsPanel'
import { scheduleSummary } from '../../views/triggers/cron'
import { zoneLabel } from '../../views/triggers/cronTime'
import { clockLabel, useClockPresentation } from '../clock-format/preference'
import { WebhookDeliveryStatus } from '../WebhookDeliveryStatus'
import { EditTriggerButton } from '../trigger-editor/EditTriggerButton'
import { RunTriggerButton } from '../trigger-editor/RunTriggerButton'
import { TriggerResultsButton } from '../trigger-editor/TriggerResultsButton'

import { anomalyReasonLabel, dayFormat, statusLabels } from './calendarData'

import type { CalendarOccurrence } from './calendarData'

export function OccurrenceDetails({
  row,
  teamId,
  timeZone,
  target,
  onOpenConversation,
}: {
  row: CalendarOccurrence
  teamId: string
  timeZone: string
  target?: { sessionId: string; title: string }
  onOpenConversation: (sessionId: string) => void
}) {
  useClockPresentation()

  return (
    <div className="space-y-3 px-4 pb-4 pt-3 text-sm text-secondary">
      <p>
        <time dateTime={row.start.toISOString()}>
          {dayFormat.format(row.start)} · {clockLabel(row.start, { timeZoneName: 'shortOffset' })}
        </time>{' '}
        · {zoneLabel(timeZone, row.start)}
      </p>
      <p>
        {t('Status')}: {statusLabels[row.status]}
        {row.anomaly?.kind === 'manual' && <> · {t('Manual run')}</>}
      </p>
      {row.status === 'missed' && (
        <p className="break-words">
          {t('Reason')}: {anomalyReasonLabel(row)}
        </p>
      )}
      {row.trigger.triggerType === 'cron' && (
        <p>
          {t('Schedule time zone')}: {zoneLabel(row.trigger.timeZone ?? 'UTC', row.start)}
        </p>
      )}
      {row.trigger.triggerType === 'webhook' && row.trigger.lastWebhookDelivery && (
        <WebhookDeliveryStatus delivery={row.trigger.lastWebhookDelivery} />
      )}
      {row.trigger.triggerType === 'place' ? (
        <p className="break-words">{scheduleSummary(row.trigger)}</p>
      ) : (
        row.trigger.scheduleDescription && (
          <p className="break-words">{row.trigger.scheduleDescription}</p>
        )
      )}
      {row.trigger.canManage && (
        <div className="flex flex-wrap gap-2">
          <EditTriggerButton
            teamId={teamId}
            trigger={row.trigger}
            onOpenConversation={onOpenConversation}
          />
          <RunTriggerButton
            teamId={teamId}
            trigger={row.trigger}
            onOpenConversation={onOpenConversation}
          />
          <TriggerResultsButton
            teamId={teamId}
            trigger={row.trigger}
            onOpenConversation={onOpenConversation}
          />
        </div>
      )}
      {target && (
        <a
          className="inline-block max-w-full break-words rounded-sm text-primary underline focus-visible:ring-2 focus-visible:ring-line-focus"
          href={`/teams/${encodeURIComponent(teamId)}/agent/${encodeURIComponent(target.sessionId)}`}
          onClick={(event) => {
            event.preventDefault()
            showBotTrigger(target.sessionId, row.trigger.id)
            onOpenConversation(target.sessionId)
          }}
        >
          {t('Open')}: {target.title}
        </a>
      )}
    </div>
  )
}

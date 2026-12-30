// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'

import { t } from '../../../i18n'
import { WebhookDeliveryStatus } from '../../../mexerica/WebhookDeliveryStatus'
import { useClockPresentation } from '../../../mexerica/clock-format/preference'
import { EditTriggerButton } from '../../../mexerica/trigger-editor/EditTriggerButton'
import { RunTriggerButton } from '../../../mexerica/trigger-editor/RunTriggerButton'
import { TriggerNewsRuns } from '../../../mexerica/trigger-editor/TriggerNewsOnly'
import { newsRunsSummary } from '../../../mexerica/trigger-editor/newsRuns'
import { composioConditions } from '../../../views/triggers/composioEvent'
import { viewerTimeZone } from '../../../views/triggers/cronTime'
import { sourceScheduleRule } from '../../../views/triggers/scheduleDisplay'
import { Switch } from '../../ui/Switch'
import { NextRuns } from '../panel/TriggerCardBody'
import { triggerSchedule } from '../panel/triggerSchedule'

import { TriggerIcon } from './triggerIcon'

import type { AgentTrigger } from '../../../api/agent-trigger-types'

/** What narrows an email or calendar Trigger; other Triggers show their filters elsewhere. */
function eventConditions(trigger: AgentTrigger): string[] {
  return trigger.triggerType === 'composio'
    ? composioConditions(trigger.composio, trigger.payloadFilters)
    : []
}

/** The row's tooltip also gives the source rule for cron schedules. */
function rowTitle(trigger: AgentTrigger, schedule: string): string {
  if (trigger.triggerType === 'cron') return `${schedule}\n${sourceScheduleRule(trigger)}`

  return schedule
}

/** One Trigger: its name and schedule on a line each, its switch beside them, what it sends under. */
export function TriggerRow({
  trigger,
  teamId,
  open,
  busy,
  onToggleOpen,
  onToggle,
}: {
  trigger: AgentTrigger
  teamId: string
  open: boolean
  busy: boolean
  onToggleOpen: () => void
  onToggle: (enabled: boolean) => void
}) {
  const { format } = useClockPresentation()
  const rule = triggerSchedule(trigger, viewerTimeZone(), undefined, format)
  const schedule =
    trigger.triggerType === 'webhook' && trigger.enabled && !trigger.nextRunAt
      ? `${rule} · ${t('Waiting for webhook')}`
      : rule
  const conditions = eventConditions(trigger)
  const newsSummary = trigger.notifyMode === 'news' ? newsRunsSummary(trigger.newsRuns) : undefined

  return (
    <div>
      {/* The row opens what the Trigger sends; the switch beside it stays a sibling under one fill. */}
      <div className="-mx-1.5 flex items-center gap-2 rounded-md px-1.5 hover:bg-state-hover">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`trigger-details-${trigger.id}`}
          title={rowTitle(trigger, schedule)}
          onClick={onToggleOpen}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md py-1.5 text-start"
        >
          <TriggerIcon
            trigger={trigger}
            className={clsx(
              'size-4 shrink-0',
              trigger.enabled ? 'text-secondary' : 'text-tertiary',
            )}
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[13px] leading-5 text-main">{trigger.name}</span>
            <span className="break-words text-xs leading-4 text-tertiary">
              {schedule}
              {trigger.eventOnlyMessage && (
                <span className="text-status-warning"> · {t('Only the incoming text')}</span>
              )}
            </span>
            {newsSummary && (
              <span className="break-words text-xs leading-4 text-secondary">{newsSummary}</span>
            )}
          </span>
        </button>
        <Switch
          checked={trigger.enabled}
          label={t('Enable {name}', { name: trigger.name })}
          disabled={!trigger.canManage || busy}
          onChange={onToggle}
        />
      </div>
      {/* Nuphos paused it for a reason the owner has to act on: that one is worth its lines. */}
      {!trigger.enabled && trigger.executionAuthorizationError && (
        <p className="mt-0.5 pl-[26px] text-xs leading-5 text-status-warning">
          {trigger.executionAuthorizationError}
        </p>
      )}
      {trigger.triggerType === 'webhook' && trigger.lastWebhookDelivery && (
        <WebhookDeliveryStatus
          delivery={trigger.lastWebhookDelivery}
          className="mt-0.5 pl-[26px]"
        />
      )}
      {open && (
        <div
          id={`trigger-details-${trigger.id}`}
          className="mt-1 flex flex-col gap-2 pb-2 ps-[26px]"
        >
          <p className="whitespace-pre-wrap break-words rounded-md bg-surface-sunken px-2 py-1.5 text-xs leading-5 text-secondary">
            {trigger.messageTemplate}
          </p>
          {trigger.eventOnlyMessage && (
            <p className="text-xs leading-5 text-status-warning">
              {t(
                'This automation uses only the incoming text. For the Bot to act, write what it should do, for example: Do what the text below asks.',
              )}
            </p>
          )}
          {conditions.map((line) => (
            <p key={line} className="break-words text-xs leading-5 text-tertiary">
              {line}
            </p>
          ))}
          {/* A paused row already says why above. */}
          {trigger.triggerType === 'cron' && trigger.enabled && <NextRuns trigger={trigger} />}
          {newsSummary && <TriggerNewsRuns runs={trigger.newsRuns} compact />}
          <div className="flex flex-wrap gap-2">
            <EditTriggerButton teamId={teamId} trigger={trigger} disabled={busy} />
            <RunTriggerButton teamId={teamId} trigger={trigger} disabled={busy} />
          </div>
        </div>
      )}
    </div>
  )
}

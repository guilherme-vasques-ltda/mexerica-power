import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { scheduleSummary } from '../../views/triggers/cron'
import { nextRunLine } from '../calendar/nextRunLine'
import { TriggerScheduleFields } from '../trigger-editor/TriggerScheduleFields'

import type { AgentTrigger, UpdateAgentTriggerInput } from '../../api/agent-trigger-types'

const weekly = (trigger: AgentTrigger) => scheduleSummary(trigger, trigger.timeZone ?? 'UTC')

export function AgendaReview({
  trigger,
  teamId,
  botName,
  onUpdated,
  onReload,
}: {
  trigger: AgentTrigger
  teamId: string
  botName: string
  onUpdated: (next: AgentTrigger) => void
  onReload: () => Promise<unknown>
}) {
  const [seen, setSeen] = useState(trigger)
  const [before, setBefore] = useState<AgentTrigger>()
  const [edit, setEdit] = useState<{ expression: string; zone: string }>()
  const busy = useRef(false)
  const client = useQueryClient()
  const update = useMutation({
    mutationFn: (patch: UpdateAgentTriggerInput) =>
      api.agentUpdateTrigger(trigger.id, patch, teamId),
  })

  if (trigger.configRevision !== seen.configRevision) {
    setSeen(trigger)
    setBefore(seen)
    setEdit(undefined)
  }

  const save = async (patch: UpdateAgentTriggerInput) => {
    if (busy.current || trigger.configRevision === undefined) return
    busy.current = true
    try {
      const next = await update.mutateAsync({ ...patch, configRevision: trigger.configRevision })

      setEdit(undefined)
      onUpdated({ ...next, canManage: trigger.canManage })
      void client.invalidateQueries({ queryKey: queryKeys.triggers(teamId) })
      if (patch.routineAgendaDecision === 'accept') toast.success(t('Automation activated.'))
    } catch (error) {
      const { code } = parseAtlasError(error)

      if (
        code === 'trigger_changed' ||
        code === 'not_found' ||
        code === 'agenda_unavailable' ||
        code === 'team_not_found' ||
        code === 'trigger_access_denied'
      ) {
        await onReload()
      } else {
        toast.apiError(t('Could not update triggers. Try again.'), error, {
          fallback: t('Check your connection and try again.'),
        })
      }
    } finally {
      busy.current = false
    }
  }

  const changed =
    before &&
    (before.cronExpression !== trigger.cronExpression || before.timeZone !== trigger.timeZone)
  const nextRun = nextRunLine(trigger, trigger.timeZone)
  const pending = update.isPending
  const canEdit = trigger.canManage && trigger.configRevision !== undefined

  return (
    <section
      aria-label={trigger.name}
      aria-busy={pending}
      className="space-y-2 px-3 py-2.5 text-start text-xs text-main"
    >
      <p className="font-medium">{trigger.name}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-secondary">{t('Responsible')}</dt>
        <dd>{botName || t('Agent')}</dd>
        <dt className="text-secondary">{t('Task')}</dt>
        <dd>
          {t(
            'Summarize my automation agenda for the next seven days in this conversation. Read the schedule only.',
          )}
        </dd>
        <dt className="text-secondary">{t('Schedule')}</dt>
        <dd>
          {t('Every week')} · {weekly(trigger)}
        </dd>
        <dt className="text-secondary">{t('Schedule time zone')}</dt>
        <dd>{trigger.timeZone}</dd>
        <dt className="text-secondary">{t('Destination')}</dt>
        <dd>{t('This conversation')}</dd>
      </dl>
      {nextRun && <p>{nextRun}</p>}
      {changed && (
        <div role="status" className="space-y-1 text-secondary">
          <p>{t('The schedule changed. Review it before activating.')}</p>
          <p>
            {t('Previous schedule: {schedule}', {
              schedule: `${weekly(before)} · ${before.timeZone}`,
            })}
          </p>
        </div>
      )}
      {edit ? (
        <fieldset disabled={pending} className="space-y-2">
          <TriggerScheduleFields
            weekly
            expression={edit.expression}
            zone={edit.zone}
            invalid={false}
            onChange={(expression, zone) => setEdit({ expression, zone })}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="xs"
              onClick={() => void save({ cronExpression: edit.expression, timeZone: edit.zone })}
            >
              {t('Save changes')}
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setEdit(undefined)}>
              {t('Cancel')}
            </Button>
          </div>
        </fieldset>
      ) : (
        canEdit && (
          <div className="flex flex-wrap gap-2">
            {trigger.routineAgenda === 'review' && (
              <Button
                size="xs"
                disabled={pending}
                onClick={() => void save({ enabled: true, routineAgendaDecision: 'accept' })}
              >
                {t('Activate routine')}
              </Button>
            )}
            <Button
              size="xs"
              variant="secondary"
              disabled={pending}
              onClick={() =>
                setEdit({
                  expression: trigger.cronExpression ?? '0 9 * * 1',
                  zone: trigger.timeZone ?? 'UTC',
                })
              }
            >
              {t('Edit schedule')}
            </Button>
            {trigger.routineAgenda === 'review' && (
              <Button
                size="xs"
                variant="ghost"
                disabled={pending}
                onClick={() => void save({ routineAgendaDecision: 'decline' })}
              >
                {t("Don't suggest in this conversation")}
              </Button>
            )}
          </div>
        )
      )}
    </section>
  )
}

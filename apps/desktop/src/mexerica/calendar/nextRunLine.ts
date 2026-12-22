// The day, time and zone an automation would next run, shown before it is switched on (MEP-461).
import { t } from '../../i18n/index.ts'
import { nextOccurrencesAfter } from '../../views/triggers/calendar/occurrences.ts'
import { viewerTimeZone } from '../../views/triggers/cronTime.ts'
import { clockLabel } from '../clock-format/preference.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'

export function nextRunLine(
  trigger: Pick<AgentTrigger, 'triggerType' | 'cronExpression' | 'timeZone'>,
  timeZone = viewerTimeZone(),
  now = new Date(),
): string | undefined {
  if (trigger.triggerType !== 'cron' || !trigger.cronExpression) return undefined
  const [next] = nextOccurrencesAfter(trigger.cronExpression, now, 1, trigger.timeZone || 'UTC')

  if (!next) return undefined
  const when = clockLabel(next, {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })

  return t('Next run: {when}.', { when })
}

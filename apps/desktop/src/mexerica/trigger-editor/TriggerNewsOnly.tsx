import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'

import { newsRunLabel, shownNewsRuns } from './newsRuns'

import type { AgentTriggerNewsRun } from '../../api/agent-trigger-types'

const dateTime = { dateStyle: 'medium', timeStyle: 'short' } as const

/** MEP-1768: a run that found nothing new stays in the history and tells nobody. */
export function TriggerNewsOnlyFields({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean
  disabled: boolean
  onChange: (checked: boolean) => void
}) {
  const label = t('Notify only when there is news')

  return (
    <div className="flex items-start justify-between gap-4 border-t border-line-control pt-3">
      <div className="space-y-1">
        <p className="text-secondary">{label}</p>
        <p className="text-xs leading-5 text-secondary">
          {t(
            'A run that finds nothing new stays in the history and does not notify you. Errors and approval requests always notify you.',
          )}
        </p>
      </div>
      <Switch label={label} checked={checked} disabled={disabled} onChange={onChange} />
    </div>
  )
}

/** The latest runs in this mode, newest first, with the Bot's reason when there was no news. */
export function TriggerNewsRuns({ runs }: { runs?: AgentTriggerNewsRun[] }) {
  const shown = shownNewsRuns(runs)

  if (!shown.length) return null

  return (
    <div className="space-y-1 pt-2">
      <p id="trigger-news-runs">{t('Latest runs')}</p>
      <ul aria-labelledby="trigger-news-runs" className="space-y-1">
        {shown.map((run) => (
          <li key={run.id} className="break-words">
            {clockLabel(run.at, dateTime)} · {newsRunLabel(run.result)}
            {run.reason && (
              <span dir="auto" className="block">
                {run.reason}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

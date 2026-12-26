import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { shortTime } from '../labels'

import { directorPause, outcomeLabel, settingsSummary } from './director-labels'
import { DirectorLines } from './DirectorLines'

import type { DirectorLogEntry } from './director-types'

function entryTitle(entry: DirectorLogEntry): string {
  if (entry.kind === 'settings') return t('Settings changed')
  if (entry.kind === 'lesson') return t('Lesson changed')
  if (entry.kind === 'reset') return t('Conversation restarted')
  if (entry.via === 'schedule')
    return t('Scheduled check: {outcome}', { outcome: outcomeLabel(entry.outcome) })

  return t('Manual check: {outcome}', { outcome: outcomeLabel(entry.outcome) })
}

/** What each wake looked at, what it did, and what it left for the owner and why. */
export function DirectorActivity({
  entries,
  isPending,
  isError,
  onRetry,
  onOpenSession,
}: {
  entries?: DirectorLogEntry[]
  isPending: boolean
  isError: boolean
  onRetry: () => void
  onOpenSession: (sessionId: string) => void
}) {
  return (
    <section aria-labelledby="director-activity" className="flex flex-col gap-1.5">
      <h3 id="director-activity" className="text-[12.5px] font-semibold text-primary">
        {t('Activity')}
      </h3>
      {isPending && !entries && (
        <p role="status" className="text-[12.5px] text-secondary">
          {t('Loading…')}
        </p>
      )}
      {isError && !entries && (
        <div className="flex items-center gap-2 text-[12.5px] text-secondary">
          {t('Could not load recent activity.')}
          <Button size="xs" variant="secondary" onClick={onRetry}>
            {t('Retry')}
          </Button>
        </div>
      )}
      {entries?.length === 0 && (
        <p className="text-xs text-secondary">{t('Checks will show up here.')}</p>
      )}
      <ul className="flex flex-col gap-2">
        {entries?.map((entry) => (
          <li
            key={entry.id}
            className="flex flex-col gap-1 border-t border-line-control/50 pt-2 first:border-t-0 first:pt-0"
          >
            <p className="flex flex-wrap items-baseline gap-x-2 text-[12.5px]">
              <span className="font-medium text-primary">{entryTitle(entry)}</span>
              {entry.kind === 'wake' && (
                <span className="text-secondary">
                  {t('looked at {n} tasks', { n: entry.looked })}
                </span>
              )}
              <span className="ms-auto text-[11px] tabular-nums text-tertiary">
                {shortTime(entry.at)}
              </span>
            </p>
            {entry.kind === 'wake' &&
              (entry.classificationCalls !== undefined || entry.decisionChecks !== undefined) && (
                <p className="text-xs tabular-nums text-secondary">
                  {[
                    entry.classificationCalls !== undefined &&
                      t('Classification passes: {n}', { n: entry.classificationCalls }),
                    entry.decisionChecks !== undefined &&
                      t('Second-opinion checks: {n}', { n: entry.decisionChecks }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            {entry.note && (
              <p className="text-xs text-secondary">
                {entry.kind === 'wake'
                  ? directorPause(entry.note)
                  : entry.kind === 'settings'
                    ? settingsSummary(entry.note)
                    : entry.note}
              </p>
            )}
            {entry.items.length > 0 && (
              <DirectorLines lines={entry.items} onOpenSession={onOpenSession} />
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

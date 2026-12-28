// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { scheduleEventText } from './autopilot-guard-texts'
import { auditOutcomeLabel } from './autopilot-notices'
import { shortTime } from './labels'

import type { AutopilotActivity, AutopilotAuditEntry } from './contract'

function modeLabel(mode: AutopilotAuditEntry['mode']): string {
  return mode === 'auto' ? t('Automatic') : t('Assisted')
}

function isRepeatedBlock(entry: AutopilotAuditEntry): boolean {
  return (
    entry.mode === 'auto' &&
    entry.outcome === 'refused_policy' &&
    entry.detailCode === 'repeated_block_threshold'
  )
}

export function AutopilotActivityList({
  activity,
  isPending,
  isError,
  onRetry,
  onOpenSession,
}: {
  activity?: AutopilotActivity
  isPending: boolean
  isError: boolean
  onRetry: () => void
  onOpenSession: (sessionId: string) => void
}) {
  if (isPending && !activity) {
    return (
      <p role="status" className="text-[12.5px] text-secondary">
        {t('Loading…')}
      </p>
    )
  }
  if (isError && !activity) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-line-control/70 p-2.5 text-[12.5px] text-secondary">
        <span>{t('Could not load recent activity.')}</span>
        <Button size="xs" variant="secondary" onClick={onRetry}>
          {t('Retry')}
        </Button>
      </div>
    )
  }

  const rows = [...(activity?.entries ?? []), ...(activity?.events ?? [])].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  )

  if (rows.length === 0) {
    return (
      <p className="rounded-lg border border-line-control/70 bg-surface-raised p-2.5 text-xs text-secondary">
        {t('No recent Autopilot activity yet.')}
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-line-control/70 bg-surface-raised p-2.5 text-xs">
      <p className="font-medium text-primary">{t('Recent activity')}</p>
      <ul className="flex flex-col gap-2">
        {rows.map((entry) => {
          const when = shortTime(entry.createdAt)

          if ('event' in entry) {
            return (
              <li
                key={entry.id}
                className="space-y-0.5 border-t border-line-control/50 pt-2 first:border-t-0 first:pt-0"
              >
                <p className="font-medium text-primary">{t('Automatic checks')}</p>
                <p className="text-secondary">
                  <span>{scheduleEventText(entry)}</span>
                  {when && (
                    <>
                      {' · '}
                      <span className="tabular-nums">{when}</span>
                    </>
                  )}
                </p>
              </li>
            )
          }

          const blocked = isRepeatedBlock(entry)

          return (
            <li
              key={entry.id}
              className="flex items-start justify-between gap-2 border-t border-line-control/50 pt-2 first:border-t-0 first:pt-0"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="truncate font-medium text-primary">{entry.taskTitle}</p>
                {blocked && (
                  <p className="text-secondary">
                    {t(
                      'The same problem returned after three attempts. Open the job to guide the Bot.',
                    )}
                  </p>
                )}
                <p className="text-secondary">
                  {!blocked && <span>{auditOutcomeLabel(entry.outcome)} · </span>}
                  <span>{modeLabel(entry.mode)}</span>
                  {when && (
                    <>
                      {' · '}
                      <span className="whitespace-nowrap tabular-nums">{when}</span>
                    </>
                  )}
                </p>
              </div>
              <Button size="xs" variant="ghost" onClick={() => onOpenSession(entry.sessionId)}>
                {t('Open task')}
              </Button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

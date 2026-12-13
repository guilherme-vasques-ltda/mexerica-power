// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { auditOutcomeLabel } from './autopilot-notices'
import { shortTime } from './labels'

import type { AutopilotAuditEntry } from './contract'

function modeLabel(mode: AutopilotAuditEntry['mode']): string {
  return mode === 'auto' ? t('Automatic') : t('Assisted')
}

export function AutopilotActivityList({
  entries,
  isPending,
  isError,
  onRetry,
  onOpenSession,
}: {
  entries?: AutopilotAuditEntry[]
  isPending: boolean
  isError: boolean
  onRetry: () => void
  onOpenSession: (sessionId: string) => void
}) {
  if (isPending && !entries) {
    return (
      <p role="status" className="text-[12.5px] text-secondary">
        {t('Loading…')}
      </p>
    )
  }
  if (isError && !entries) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-line-control/70 p-2.5 text-[12.5px] text-secondary">
        <span>{t('Could not load recent activity.')}</span>
        <Button size="xs" variant="secondary" onClick={onRetry}>
          {t('Retry')}
        </Button>
      </div>
    )
  }

  const rows = entries ?? []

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

          return (
            <li
              key={entry.id}
              className="flex items-start justify-between gap-2 border-t border-line-control/50 pt-2 first:border-t-0 first:pt-0"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="truncate font-medium text-primary">{entry.taskTitle}</p>
                <p className="text-secondary">
                  <span>{auditOutcomeLabel(entry.outcome)}</span>
                  {' · '}
                  <span>{modeLabel(entry.mode)}</span>
                  {when && (
                    <>
                      {' · '}
                      <span className="tabular-nums">{when}</span>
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

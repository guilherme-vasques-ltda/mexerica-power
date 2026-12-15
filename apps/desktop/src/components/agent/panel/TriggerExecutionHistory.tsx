import { useEffect, useState } from 'react'

import { api } from '../../../api'
import { locale, t } from '../../../i18n'
import { triggerExecutionStatus } from '../../../lib/triggerExecutionStatus'
import { triggerRunLabel } from '../../../lib/triggerRunLabel'

import type { TriggerExecution } from '../../../api/agent-trigger-types'

const timestamp = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' })

export function TriggerExecutionHistory({
  triggerId,
  teamId,
}: {
  triggerId: string
  teamId?: string
}) {
  const [rows, setRows] = useState<TriggerExecution[]>()
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>

    async function fetchRecent() {
      try {
        const page = await api.agentListTriggerExecutions(triggerId, { limit: 8 }, teamId)

        if (active) {
          setRows(page.executions)
          setError(false)
        }
      } catch {
        if (active) setError(true)
      } finally {
        if (active) timer = setTimeout(() => void fetchRecent(), 30_000)
      }
    }
    void fetchRecent()

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [triggerId, teamId])

  return (
    <section className="space-y-1 text-xs">
      <h4 className="font-medium text-main">{t('Recent executions')}</h4>
      {error && (
        <p role="status" className="text-status-danger">
          {t('Could not load execution history.')}
        </p>
      )}
      {!error && !rows && <p className="text-tertiary">{t('Loading…')}</p>}
      {!error && rows?.length === 0 && <p className="text-tertiary">{t('No executions yet')}</p>}
      {rows && rows.length > 0 && (
        <ul className="divide-y divide-line-control">
          {rows.map((row) => (
            <li key={row.fireId} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 py-1.5">
              <time className="tabular-nums text-tertiary" dateTime={row.receivedAt}>
                {timestamp.format(new Date(row.receivedAt))}
              </time>
              <span className="text-secondary">
                {triggerRunLabel({ id: triggerId, kind: row.kind })?.label}
              </span>
              <span className="rounded bg-surface-sunken px-1.5 py-0.5 font-medium text-main">
                {triggerExecutionStatus(row.status)}
              </span>
              {row.reason === 'active_turn' && (
                <span className="text-secondary">{t('Task already running')}</span>
              )}
              {row.readOnly && <span className="text-secondary">{t('Read-only execution')}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

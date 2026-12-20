import { Workflow } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'

import { shortTime, statusLabel } from './labels'
import { StatusIcon } from './StatusIcon'
import { rowClass } from './tower-row-class'
import { GroupHeader } from './TowerGroupHeader'
import { RequestRow } from './TowerRequestRow'

import type { BergaRequest, TowerStatus } from './contract'
import type { TowerRow } from './tower-model'
import type { KeyboardEvent } from 'react'

export type Selection = { kind: 'item'; id: string } | { kind: 'request'; id: string } | null

type Props = {
  requests: BergaRequest[]
  groups: { status: TowerStatus; rows: TowerRow[] }[]
  selected: Selection
  botName: (botId: string) => string | undefined
  onSelect: (selection: Selection) => void
  onOpenSession: (sessionId: string) => void
  /** Narrow left rail while a detail is open on a wide screen. */
  compact?: boolean
}

/** Up and down move between rows, as in a mail list; Home and End go to the ends. */
function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End']

  if (!keys.includes(event.key)) return
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-tower-row]')]
  const index = rows.indexOf(document.activeElement as HTMLElement)
  const last = rows.length - 1
  const targets: Record<string, number> = {
    ArrowDown: Math.min(last, index + 1),
    ArrowUp: Math.max(0, index - 1),
    Home: 0,
    End: last,
  }
  const next = targets[event.key]

  if (next < 0 || next >= rows.length) return
  event.preventDefault()
  rows[next].focus()
}

export function TowerList({
  requests,
  groups,
  selected,
  botName,
  onSelect,
  onOpenSession,
  compact = false,
}: Props) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set(['done']))

  function toggle(key: string) {
    const next = new Set(closed)

    if (next.has(key)) next.delete(key)
    else next.add(key)
    setClosed(next)
  }

  return (
    <div className="flex flex-col gap-3" onKeyDown={moveFocus}>
      {requests.length > 0 && (
        <section aria-label={t('Requests')}>
          <GroupHeader
            label={t('Requests')}
            count={requests.length}
            open={!closed.has('requests')}
            onToggle={() => toggle('requests')}
            controls="berga-group-requests"
            icon={<Workflow aria-hidden className="size-3.5 text-secondary" />}
            onPanel={compact}
          />
          {!closed.has('requests') && (
            <ul id="berga-group-requests" className="mt-1 flex flex-col">
              {requests.map((request) => (
                <RequestRow
                  key={request.id}
                  request={request}
                  selected={selected?.kind === 'request' && selected.id === request.id}
                  botName={botName}
                  onSelect={() => onSelect({ kind: 'request', id: request.id })}
                  onOpenSession={onOpenSession}
                  compact={compact}
                />
              ))}
            </ul>
          )}
        </section>
      )}
      {groups.map(({ status, rows }) => (
        <section key={status} aria-label={statusLabel(status)}>
          <GroupHeader
            label={statusLabel(status)}
            count={rows.length}
            open={!closed.has(status)}
            onToggle={() => toggle(status)}
            controls={`berga-group-${status}`}
            icon={<StatusIcon status={status} />}
            onPanel={compact}
          />
          {!closed.has(status) && (
            <ul id={`berga-group-${status}`} className="mt-1 flex flex-col">
              {rows.map((row) => {
                const isSelected = selected?.kind === 'item' && selected.id === row.sessionId

                return (
                  <li key={row.sessionId}>
                    <button
                      type="button"
                      data-tower-row=""
                      aria-current={isSelected || undefined}
                      onClick={() => onSelect({ kind: 'item', id: row.sessionId })}
                      className={rowClass(isSelected)}
                    >
                      <StatusIcon status={row.live} />
                      <span className="min-w-0 flex-1 truncate text-primary">
                        {row.title || t('Untitled')}
                      </span>
                      {!compact && (
                        <>
                          <span className="hidden max-w-36 shrink-0 truncate text-[12px] text-secondary @[32rem]:inline">
                            {row.botName ?? (row.botId ? botName(row.botId) : undefined) ?? ''}
                          </span>
                          <span className="w-20 shrink-0 text-right text-[12px] tabular-nums text-tertiary">
                            {shortTime(row.updatedAt)}
                          </span>
                        </>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}

import clsx from 'clsx'
import { ChevronDown, ChevronRight, Workflow } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'

import { shortTime, statusLabel } from './labels'
import { StatusIcon } from './StatusIcon'
import { TowerRequestRow } from './TowerRequestRow'

import type { BergaRequest, TowerStatus } from './contract'
import type { TowerRow } from './tower-model'
import type { KeyboardEvent, ReactNode } from 'react'

export type Selection = { kind: 'item'; id: string } | { kind: 'request'; id: string } | null

type Props = {
  requests: BergaRequest[]
  groups: { status: TowerStatus; rows: TowerRow[] }[]
  selected: Selection
  botName: (botId: string) => string | undefined
  onSelect: (selection: Selection) => void
  onOpenSession: (sessionId: string) => void
}

const STATUS_PILL_TONE: Record<TowerStatus, string> = {
  attention: 'bg-status-attention/15 text-status-attention',
  ready: 'bg-status-attention/15 text-status-attention',
  blocked: 'bg-status-danger/15 text-status-danger',
  failed: 'bg-status-danger/15 text-status-danger',
  done: 'bg-status-success/15 text-status-success',
  unknown: 'bg-status-warning/15 text-status-warning',
  working: 'bg-surface-sunken text-secondary',
  waiting: 'bg-surface-sunken text-secondary',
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

function GroupHeader({
  label,
  count,
  open,
  onToggle,
  icon,
  controls,
}: {
  label: string
  count: number
  open: boolean
  onToggle: () => void
  icon: ReactNode
  controls: string
}) {
  return (
    <h3 className="sticky top-0 z-[1] border-b border-line-control/50 bg-surface-sunken/55 backdrop-blur-sm">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={controls}
        onClick={onToggle}
        className="flex h-8 w-full cursor-pointer items-center gap-2 px-3 text-left text-[11.5px] font-semibold uppercase tracking-wide text-secondary outline-none hover:bg-state-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus @[40rem]:px-4"
      >
        {open ? (
          <ChevronDown aria-hidden className="size-3.5 text-tertiary" />
        ) : (
          <ChevronRight aria-hidden className="size-3.5 text-tertiary" />
        )}
        {icon}
        <span className="min-w-0 truncate">{label}</span>
        <span className="rounded-full bg-surface-raised/80 px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums text-secondary">
          {count}
        </span>
      </button>
    </h3>
  )
}

const rowClass = (selected: boolean) =>
  clsx(
    'group flex min-h-12 w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left text-[13.5px] outline-none transition-colors @[40rem]:px-4',
    'hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus',
    selected && 'bg-state-selected',
  )

function ItemRow({
  row,
  selected,
  executor,
  onSelect,
}: {
  row: TowerRow
  selected: boolean
  executor?: string
  onSelect: () => void
}) {
  const origin = row.source === 'bot' ? t('Bot conversation') : t('Task')
  const subtitle = [executor, row.summary ?? origin].filter(Boolean).join(' · ')

  return (
    <li className="border-b border-line-control/40 last:border-b-0">
      <button
        type="button"
        data-tower-row=""
        aria-current={selected || undefined}
        onClick={onSelect}
        className={rowClass(selected)}
      >
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface-sunken/80">
          <StatusIcon status={row.live} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-primary">
            {row.title || t('Untitled')}
          </span>
          {subtitle && (
            <span className="mt-0.5 block truncate text-[12px] text-secondary">{subtitle}</span>
          )}
        </span>
        <span
          className={clsx(
            'hidden shrink-0 rounded-md px-2 py-0.5 text-[11.5px] font-medium @[44rem]:inline',
            STATUS_PILL_TONE[row.live],
          )}
        >
          {statusLabel(row.live)}
        </span>
        <span className="w-20 shrink-0 text-right text-[12px] tabular-nums text-tertiary">
          {shortTime(row.updatedAt)}
        </span>
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-tertiary/60 transition-transform group-hover:translate-x-0.5 group-hover:text-secondary"
        />
      </button>
    </li>
  )
}

export function TowerList({ requests, groups, selected, botName, onSelect, onOpenSession }: Props) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set(['done']))

  function toggle(key: string) {
    const next = new Set(closed)

    if (next.has(key)) next.delete(key)
    else next.add(key)
    setClosed(next)
  }

  return (
    <div className="flex flex-col" onKeyDown={moveFocus}>
      {requests.length > 0 && (
        <section aria-label={t('Requests')}>
          <GroupHeader
            label={t('Requests')}
            count={requests.length}
            open={!closed.has('requests')}
            onToggle={() => toggle('requests')}
            controls="berga-group-requests"
            icon={<Workflow aria-hidden className="size-3.5 text-secondary" />}
          />
          {!closed.has('requests') && (
            <ul id="berga-group-requests" className="flex flex-col">
              {requests.map((request) => (
                <TowerRequestRow
                  key={request.id}
                  request={request}
                  selected={selected?.kind === 'request' && selected.id === request.id}
                  botName={botName}
                  onSelect={() => onSelect({ kind: 'request', id: request.id })}
                  onOpenSession={onOpenSession}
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
          />
          {!closed.has(status) && (
            <ul id={`berga-group-${status}`} className="flex flex-col">
              {rows.map((row) => (
                <ItemRow
                  key={row.sessionId}
                  row={row}
                  selected={selected?.kind === 'item' && selected.id === row.sessionId}
                  executor={row.botName ?? (row.botId ? botName(row.botId) : undefined)}
                  onSelect={() => onSelect({ kind: 'item', id: row.sessionId })}
                />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}

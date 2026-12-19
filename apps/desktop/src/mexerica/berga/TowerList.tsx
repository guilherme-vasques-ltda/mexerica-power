import clsx from 'clsx'
import { ChevronDown, ChevronRight, Workflow } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'

import {
  pauseLabel,
  requestRowLabel,
  shortTime,
  statusLabel,
  stepLabel,
  stepReason,
  stepTone,
} from './labels'
import { StatusIcon } from './StatusIcon'
import { requestDisplayStatus, stepProgress } from './tower-model'
import { GroupHeader } from './TowerGroupHeader'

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

const rowClass = (selected: boolean) =>
  clsx(
    'group flex min-h-9 w-full cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-left text-[13px] outline-none',
    'hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus',
    selected && 'bg-state-selected',
  )

function RequestRow({
  request,
  selected,
  botName,
  onSelect,
  onOpenSession,
}: {
  request: BergaRequest
  selected: boolean
  botName: Props['botName']
  onSelect: () => void
  onOpenSession: (sessionId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const { done, total } = stepProgress(request)
  const stepsId = `berga-request-steps-${request.id}`
  const display = requestDisplayStatus(request)
  const label = requestRowLabel(request)
  const expanded = open && !selected

  return (
    <li>
      <div className="flex items-center gap-1">
        {selected ? (
          <span aria-hidden className="size-7 shrink-0" />
        ) : (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={stepsId}
            aria-label={open ? t('Hide steps') : t('Show steps')}
            onClick={() => setOpen(!open)}
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-tertiary outline-none hover:bg-state-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus"
          >
            {open ? (
              <ChevronDown aria-hidden className="size-3.5" />
            ) : (
              <ChevronRight aria-hidden className="size-3.5" />
            )}
          </button>
        )}
        <button
          type="button"
          data-tower-row=""
          aria-current={selected || undefined}
          onClick={onSelect}
          className={rowClass(selected)}
        >
          <StatusIcon status={display} />
          <span className="min-w-0 flex-1 truncate text-primary">
            {request.title || t('Untitled')}
          </span>
          {!selected && (
            <>
              {pauseLabel(request) && (
                <span className="shrink-0 rounded-md bg-surface-sunken px-1.5 py-0.5 text-[12px] font-medium text-secondary">
                  {pauseLabel(request)}
                </span>
              )}
              <span className="shrink-0 text-[12px] tabular-nums text-secondary">
                {t('{done} of {total} steps', { done, total })}
              </span>
              {(!pauseLabel(request) || display === 'attention') && (
                <span
                  className={clsx(
                    'hidden shrink-0 truncate text-right text-[12px] text-secondary @[40rem]:inline',
                    display === 'attention' ? 'max-w-48' : 'w-24',
                  )}
                >
                  {label}
                </span>
              )}
            </>
          )}
        </button>
      </div>
      {expanded && (
        <ol
          id={stepsId}
          aria-label={t('Steps')}
          className="ml-9 border-l border-line-control/70 pl-2"
        >
          {request.steps.map((step, index) => {
            const { sessionId } = step
            const bot = botName(step.botId)

            return (
              <li
                key={`${String(index)}-${step.sessionId ?? step.title}`}
                className="flex min-h-8 items-center gap-2 py-1 text-[12.5px]"
              >
                <StatusIcon
                  status={step.status}
                  outcome={step.outcome?.kind}
                  label={stepLabel(step)}
                  labelled
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-primary">{step.title || t('Untitled')}</span>
                  {stepReason(step) && (
                    <span className="block truncate text-[12px] text-secondary">
                      {stepReason(step)}
                    </span>
                  )}
                </span>
                <span className="max-w-64 shrink-0 truncate text-right text-[12px]">
                  <span className={`font-medium ${stepTone(step)}`}>{stepLabel(step)}</span>
                  {bot && (
                    <span className="text-secondary"> · {t('Bot {name}', { name: bot })}</span>
                  )}
                </span>
                {sessionId && (
                  <button
                    type="button"
                    onClick={() => onOpenSession(sessionId)}
                    className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[12px] font-medium text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
                  >
                    {t('Open')}
                  </button>
                )}
              </li>
            )
          })}
        </ol>
      )}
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
                      <span className="hidden max-w-36 shrink-0 truncate text-[12px] text-secondary @[32rem]:inline">
                        {row.botName ?? (row.botId ? botName(row.botId) : undefined) ?? ''}
                      </span>
                      <span className="w-20 shrink-0 text-right text-[12px] tabular-nums text-tertiary">
                        {shortTime(row.updatedAt)}
                      </span>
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

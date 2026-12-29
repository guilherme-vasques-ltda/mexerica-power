import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { locale, t } from '../../i18n'

import { currentGoalDistance, validGoalNumber } from './goal-number'

import type { GoalCommand, GoalRow } from './contract'
import type { GoalList } from './queries'

const when = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' })
const number = new Intl.NumberFormat(locale)
const labels = {
  active: () => t('Active'),
  paused: () => t('Paused'),
  closed: () => t('Done'),
  expired: () => t('Expired'),
}

export function GoalCard({
  row,
  sources,
  agent,
  busy,
  onOpen,
  onAct,
}: {
  row: GoalRow
  sources: GoalList['sources']
  busy: boolean
  agent?: string
  onOpen: () => void
  onAct: (command: GoalCommand) => void
}) {
  const [value, setValue] = useState('')
  const [target, setTarget] = useState('')
  const [removing, setRemoving] = useState(false)
  const open = row.status === 'active' || row.status === 'paused'
  const listName =
    row.source.kind === 'overdue' &&
    sources.find(({ id }) => row.source.kind === 'overdue' && id === row.source.listId)?.name
  const distance = currentGoalDistance(row)
  const last = row.history.at(-1)
  const valueOrDash = (value: number | null | undefined) =>
    value == null ? t('Not verified') : number.format(value)

  return (
    <li className="space-y-2 rounded-lg border border-line-control px-3 py-2.5 text-[13px] text-secondary">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <strong className="text-primary">{row.title}</strong>
        <Button size="sm" variant="ghost" onClick={onOpen}>
          {agent || t('Open conversation')}
        </Button>
      </div>
      <p>
        {labels[row.status]()} ·{' '}
        {row.source.kind === 'manual'
          ? t('Manual')
          : `${t('My tasks')} · ${listName || (row.source.listId === 'inbox' ? t('Inbox') : t('Not available'))} · ${t('Overdue')}`}
      </p>
      <p>
        {t('Goal value')} {row.direction === 'at_most' ? '≤' : '≥'} {number.format(row.target)} ·{' '}
        {t('Deadline')} {when.format(new Date(row.deadlineAt))}
      </p>
      <p>
        {t('Latest')} {valueOrDash(row.lastGood?.value)}{' '}
        {row.lastGood && `· ${when.format(new Date(row.lastGood.at))}`}
      </p>
      {last?.value === null && (
        <p>
          {t('Last check')} · {t('Not available')} · {when.format(new Date(last.at))}
        </p>
      )}
      {row.status === 'expired' && !row.deadlineVerified && <p>{t('Not verified')}</p>}
      {distance !== null && (
        <p>
          {distance === 0
            ? t('Goal reached')
            : t('Difference from goal') + ' ' + number.format(distance)}
        </p>
      )}
      {row.stagnant && <p>{t('No progress in the last three checks.')}</p>}
      {row.nextCheckAt && row.source.kind === 'overdue' && (
        <p>
          {t('Next check')} · {when.format(new Date(row.nextCheckAt))}
        </p>
      )}
      {row.history.length > 0 && (
        <details>
          <summary className="cursor-pointer">{t('History')}</summary>
          <ul className="ps-3">
            {[...row.history].reverse().map((reading) => (
              <li key={reading.at}>
                {when.format(new Date(reading.at))} · {valueOrDash(reading.value)} ·{' '}
                {t('Goal value')} {number.format(reading.target)}
                {reading.by && ` · ${t('Manual')}`}
              </li>
            ))}
          </ul>
        </details>
      )}
      {open && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {row.status === 'active' && row.source.kind === 'manual' && (
              <label>
                {t('Value')}
                <input
                  className={`${fieldClass} ms-2 h-8 w-20 px-2`}
                  type="number"
                  min={0}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                />
              </label>
            )}
            {row.status === 'active' && (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy || (row.source.kind === 'manual' && !validGoalNumber(value))}
                onClick={() =>
                  onAct(
                    row.source.kind === 'manual'
                      ? { action: 'check', value: Number(value) }
                      : { action: 'check' },
                  )
                }
              >
                {row.source.kind === 'manual' ? t('Save') : t('Check now')}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                onAct({
                  action: 'change',
                  revision: row.revision,
                  status: row.status === 'active' ? 'paused' : 'active',
                })
              }
            >
              {row.status === 'active' ? t('Pause') : t('Resume')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => onAct({ action: 'change', revision: row.revision, status: 'closed' })}
            >
              {t('Done')}
            </Button>
          </div>
          <details>
            <summary className="cursor-pointer">{t('Edit')}</summary>
            <label>
              {t('Goal value')}
              <input
                className={`${fieldClass} ms-2 h-8 w-20 px-2`}
                type="number"
                min={0}
                placeholder={String(row.target)}
                value={target}
                onChange={(event) => setTarget(event.target.value)}
              />
            </label>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || !validGoalNumber(target)}
              onClick={() =>
                onAct({ action: 'change', revision: row.revision, target: Number(target) })
              }
            >
              {t('Save')}
            </Button>
          </details>
        </>
      )}
      {!open && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemoving(true)}>
          {t('Remove')}
        </Button>
      )}
      <ConfirmDialog
        open={removing}
        destructive
        title={t('Remove “{name}”?', { name: row.title })}
        description={t('This deletes the goal and its history.')}
        confirmLabel={t('Remove')}
        onConfirm={() => {
          onAct({ action: 'remove' })
          setRemoving(false)
        }}
        onClose={() => setRemoving(false)}
      />
    </li>
  )
}

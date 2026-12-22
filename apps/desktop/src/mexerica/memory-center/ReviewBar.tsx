import clsx from 'clsx'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { Expiry } from './Controls'
import { expiration } from './dates'
import { useCenterWrite } from './queries'

import type { AgentMemoryItem } from '../../api'
import type { CenterCommand, CheckCounts } from './contract'
import type { Owner } from './queries'

export type Freshness = keyof CheckCounts
type Batch = Extract<CenterCommand, { op: 'batch' }>
type Props = {
  owner: Owner
  checks: CheckCounts
  freshness: Freshness | null
  onFreshness: (next: Freshness | null) => void
  selected: AgentMemoryItem[]
  onClear: () => void
}

/** The server takes this many memories per change. */
const LIMIT = 50

export function ReviewBar({ owner, checks, freshness, onFreshness, selected, onClear }: Props) {
  const filters = [
    { value: null, label: t('All memories') },
    { value: 'stale', label: t('Need a check ({count})', { count: checks.stale }) },
    { value: 'soon', label: t('Due in 15 days ({count})', { count: checks.soon }) },
  ] as const

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-control/60 px-6 py-2 text-[12px]">
      <div role="group" aria-label={t('Filter memories')} className="flex flex-wrap gap-1">
        {filters.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={freshness === value}
            onClick={() => onFreshness(value)}
            className={clsx(
              'h-7 rounded-md px-2.5 tabular-nums transition-colors',
              freshness === value
                ? 'bg-surface-sunken text-main'
                : 'text-tertiary hover:bg-state-hover hover:text-secondary',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {selected.length > 0 && <BatchActions owner={owner} selected={selected} onClear={onClear} />}
    </div>
  )
}

function BatchActions({ owner, selected, onClear }: Pick<Props, 'owner' | 'selected' | 'onClear'>) {
  const [mode, setMode] = useState<'validity' | 'remove' | null>(null)
  const [until, setUntil] = useState('')
  const write = useCenterWrite<Batch>(owner)
  const validUntil = expiration(until)
  const tooMany = selected.length > LIMIT
  const busy = write.isPending || tooMany
  const send = async (change: Pick<Batch, 'action' | 'validUntil'>) => {
    const items = selected.map(({ id, governance }) => ({
      id,
      revision: governance?.revision ?? 0,
    }))
    const { done, conflicts } = await write.mutateAsync({ op: 'batch', items, ...change })

    if (done) toast.success(t('Memories updated: {count}.', { count: done }))
    if (conflicts.length)
      toast.info(
        t('Memories left as they were because they changed in the meantime: {count}.', {
          count: conflicts.length,
        }),
      )
    setMode(null)
    onClear()
  }
  // The failure already shows as a toast, and the selection stays for another try.
  const submit = (change: Pick<Batch, 'action' | 'validUntil'>) =>
    void send(change).catch(() => undefined)

  return (
    <div className="ms-auto flex flex-wrap items-center gap-2">
      <span role="status" className="text-secondary tabular-nums">
        {selected.length === 1
          ? t('1 memory selected')
          : t('{count} memories selected', { count: selected.length })}
      </span>
      <Button variant="ghost" size="xs" disabled={write.isPending} onClick={onClear}>
        {t('Clear selection')}
      </Button>
      {tooMany && (
        <span className="text-status-warning">
          {t('Select up to {count} at a time.', { count: LIMIT })}
        </span>
      )}
      {mode === 'validity' ? (
        <>
          <Expiry label={t('Valid until')} value={until} onChange={setUntil} />
          <Button
            size="xs"
            disabled={busy || !validUntil}
            onClick={() => submit({ action: 'validity', validUntil })}
          >
            {t('Save validity')}
          </Button>
          <Button variant="ghost" size="xs" onClick={() => setMode(null)}>
            {t('Cancel')}
          </Button>
        </>
      ) : (
        <>
          <Button
            variant="secondary"
            size="xs"
            disabled={busy}
            onClick={() => submit({ action: 'verify' })}
          >
            {t('Still holds')}
          </Button>
          <Button variant="secondary" size="xs" disabled={busy} onClick={() => setMode('validity')}>
            {t('Set validity')}
          </Button>
          <Button variant="secondary" size="xs" disabled={busy} onClick={() => setMode('remove')}>
            {t('Remove')}
          </Button>
        </>
      )}
      {mode === 'remove' && (
        <AppAlertDialog
          open
          destructive
          title={t('Remove selected memories')}
          description={t('Memories to remove: {count}. You can restore them later from Removed.', {
            count: selected.length,
          })}
          confirmLabel={t('Remove')}
          onConfirm={() => send({ action: 'remove' })}
          onClose={() => setMode(null)}
        />
      )}
    </div>
  )
}

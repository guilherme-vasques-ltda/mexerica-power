import clsx from 'clsx'
import { ClockPlus, LoaderCircle, MailOpen, RotateCw, X } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'

const actionMarks = { open: MailOpen, retry: RotateCw, snooze: ClockPlus, dismiss: X }

export type FollowUpCardAction = keyof typeof actionMarks

function ActionMark({
  action,
  pending,
}: {
  action: FollowUpCardAction
  pending?: FollowUpCardAction
}) {
  const Icon = pending === action ? LoaderCircle : actionMarks[action]

  return (
    <Icon
      aria-hidden
      className={clsx('size-3.5 shrink-0', pending === action && 'motion-safe:animate-spin')}
    />
  )
}

export function FollowUpActions({
  state,
  managed,
  pending,
  onChange,
}: {
  state: FollowUpCard['state']
  managed: boolean
  pending?: FollowUpCardAction
  onChange: (action: FollowUpCardAction) => void
}) {
  const busy = pending !== undefined
  const retry = managed && state === 'unavailable'
  const openVariant = retry ? 'ghost' : 'secondary'
  const canSnooze = state !== 'scheduled' && state !== 'paused'
  const actionClass =
    'h-auto min-h-7 justify-start gap-1.5 px-2 py-1.5 text-start text-xs leading-tight whitespace-normal'

  return (
    <div
      className={clsx(
        'inline-grid max-w-full items-center gap-1.5 align-top',
        retry
          ? 'grid-cols-[repeat(2,minmax(0,max-content))] @[22rem]/commitment:grid-cols-[repeat(4,minmax(0,max-content))]'
          : 'grid-flow-col auto-cols-[minmax(0,max-content)]',
      )}
      aria-busy={busy}
    >
      {retry && (
        <Button
          size="sm"
          variant="ghost"
          className={clsx(
            actionClass,
            'bg-status-danger text-inverse enabled:hover:bg-status-danger enabled:hover:text-inverse enabled:hover:shadow-[var(--surface-shadow)]',
          )}
          disabled={busy}
          focusableWhenDisabled={pending === 'retry'}
          onClick={() => onChange('retry')}
        >
          <ActionMark action="retry" pending={pending} />
          {t('Retry')}
        </Button>
      )}
      <Button
        size="sm"
        variant={state === 'pending' ? 'primary' : openVariant}
        className={actionClass}
        disabled={busy || state === 'paused'}
        focusableWhenDisabled={pending === 'open'}
        aria-haspopup="dialog"
        onClick={() => onChange('open')}
      >
        <ActionMark action="open" pending={pending} />
        {t('Open')}
      </Button>
      {canSnooze && (
        <Button
          size="sm"
          variant="ghost"
          className={actionClass}
          disabled={busy}
          focusableWhenDisabled={pending === 'snooze'}
          onClick={() => onChange('snooze')}
        >
          <ActionMark action="snooze" pending={pending} />
          {`${t('Snooze')} · ${t('1 hour')}`}
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        className={actionClass}
        disabled={busy}
        focusableWhenDisabled={pending === 'dismiss'}
        onClick={() => onChange('dismiss')}
      >
        <ActionMark action="dismiss" pending={pending} />
        {t('Dismiss')}
      </Button>
    </div>
  )
}

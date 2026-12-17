import { AlarmClock, RotateCcw, ScanSearch } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import {
  directorName,
  modeLabel,
  outcomeLabel,
  skipLabel,
  tokensLabel,
  untilLabel,
} from './director-labels'
import { DIRECTOR_MODES } from './director-types'

import type { DirectorView } from './director-types'
import type { DirectorWrites } from './useDirectorWrites'

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[11px] text-tertiary">{label}</dt>
      <dd className="text-[12.5px] text-primary">{value}</dd>
    </div>
  )
}

function lastWake(view: DirectorView): string {
  const { lastOutcome, lastSkipReason } = view.status
  const outcome = outcomeLabel(lastOutcome)

  return lastOutcome === 'skipped' && lastSkipReason
    ? `${outcome} (${skipLabel(lastSkipReason)})`
    : outcome
}

/** The window's side: the mode, what the last wake did, and the buttons that wake it now. */
export function DirectorSidebar({
  view,
  writes,
  now,
  lessonsSupported,
  onLessons,
}: {
  view: DirectorView
  writes: DirectorWrites
  now: number
  lessonsSupported: boolean
  onLessons: () => void
}) {
  const [confirm, setConfirm] = useState(false)
  const next = view.mode === 'off' ? undefined : untilLabel(view.status.nextWakeAt, now)
  const { busy } = writes

  return (
    <aside className="flex w-full flex-col gap-3 @[46rem]:w-56 @[46rem]:shrink-0">
      <div>
        <h2 className="text-[15px] font-semibold text-primary">{directorName()}</h2>
        <p className="text-xs text-secondary">
          {next ? t('Next wake {when}', { when: next }) : t('Not scheduled')}
        </p>
      </div>
      <div role="radiogroup" aria-label={t('Mode')} className="flex flex-col gap-1">
        {DIRECTOR_MODES.map((mode) => (
          <Button
            key={mode}
            role="radio"
            aria-checked={view.mode === mode}
            size="xs"
            variant={view.mode === mode ? 'primary' : 'secondary'}
            className="justify-start"
            disabled={busy}
            onClick={() => view.mode !== mode && writes.save.mutate({ mode })}
          >
            {modeLabel(mode)}
          </Button>
        ))}
        <p className="text-[11px] leading-4 text-secondary">
          {view.autonomousReady
            ? t('Autonomous acts on its own within your limits.')
            : t(
                'Autonomous only acts once Berga has its tools with approval; until then it works as Learning.',
              )}
        </p>
      </div>
      <dl className="flex flex-col gap-2">
        <div className="flex items-end justify-between gap-2">
          <Stat label={t('Lessons')} value={String(view.status.lessons)} />
          {lessonsSupported && (
            <Button size="xs" variant="ghost" onClick={onLessons}>
              {t('Manage lessons')}
            </Button>
          )}
        </div>
        <Stat
          label={t('Tokens this week (estimated)')}
          value={tokensLabel(view.status.tokensThisWeek)}
        />
        <Stat label={t('Last wake')} value={lastWake(view)} />
      </dl>
      <div className="flex flex-col gap-1">
        <Button
          size="xs"
          variant="secondary"
          className="justify-start"
          disabled={busy}
          onClick={() => writes.wake.mutate('now')}
        >
          <AlarmClock aria-hidden className="size-3.5" />
          {t('Wake now')}
        </Button>
        <Button
          size="xs"
          variant="secondary"
          className="justify-start"
          disabled={busy}
          onClick={() => writes.wake.mutate('sweep')}
        >
          <ScanSearch aria-hidden className="size-3.5" />
          {t('Sweep tasks')}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          className="justify-start"
          disabled={busy}
          onClick={() => setConfirm(true)}
        >
          <RotateCcw aria-hidden className="size-3.5" />
          {t('Restart conversation')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        title={t('Restart the Director’s conversation?')}
        description={t(
          'It forgets what it has already seen and its last summary. The activity log stays.',
        )}
        confirmLabel={t('Restart')}
        destructive
        onConfirm={() => {
          setConfirm(false)
          writes.reset.mutate()
        }}
        onClose={() => setConfirm(false)}
      />
    </aside>
  )
}

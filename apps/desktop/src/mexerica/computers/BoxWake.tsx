import { Loader2, RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { boxWakePhase } from './box-wake-phase'

import type { BoxWakePhase } from './box-wake-phase'
import type { BoxRestart } from '../../views/settings/boxRestartPresentation'

/** The step of a restart under way, moved on every second; undefined without one. */
export function useBoxWakePhase(restart: BoxRestart | undefined): BoxWakePhase | undefined {
  const [now, setNow] = useState(() => Date.now())
  const kind = restart?.kind
  const startedAt = restart?.startedAt

  useEffect(() => {
    if (startedAt === undefined) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1_000)

    return () => clearInterval(timer)
  }, [startedAt])

  return kind === undefined || startedAt === undefined
    ? undefined
    : boxWakePhase(kind, now - startedAt)
}

/** Asks to wake the Box again once waking it failed; the backend joins a resume already under way. */
export function BoxWakeRetry({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <div className="mt-2">
      <Button size="sm" variant="secondary" disabled={busy} onClick={onClick}>
        {busy ? (
          <Loader2 aria-hidden className="h-3 w-3 animate-spin" />
        ) : (
          <RotateCcw aria-hidden className="h-3 w-3" />
        )}
        {t('Try again')}
      </Button>
    </div>
  )
}

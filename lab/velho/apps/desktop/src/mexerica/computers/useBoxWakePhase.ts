import { useEffect, useState } from 'react'

import { boxWakePhase } from './box-wake-phase'

import type { BoxRestart } from '../../views/settings/boxRestartPresentation'
import type { BoxWakePhase } from './box-wake-phase'

/** The step of a restart under way, moved on every second; undefined without one. */
export function useBoxWakePhase(restart: BoxRestart | undefined): BoxWakePhase | undefined {
  const [now, setNow] = useState(() => Date.now())
  const startedAt = restart?.startedAt

  useEffect(() => {
    if (startedAt === undefined) return
    const timer = setInterval(() => setNow(Date.now()), 1_000)

    return () => clearInterval(timer)
  }, [startedAt])

  // A restart started after the last tick has not waited at all yet.
  return restart && boxWakePhase(restart.kind, Math.max(0, now - restart.startedAt))
}

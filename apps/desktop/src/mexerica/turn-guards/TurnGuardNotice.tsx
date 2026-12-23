import { useEffect, useState, useSyncExternalStore } from 'react'

import { t } from '../../i18n'

import { quietMinutes, subscribeTurnGuards, turnGuardState } from './turnGuards'

/** A discreet line above the composer, by Stop, while a turn needs a look. */
export function TurnGuardNotice({ streamId }: { streamId: string | null | undefined }) {
  const state = useSyncExternalStore(subscribeTurnGuards, () => turnGuardState(streamId))
  const [now, setNow] = useState(() => Date.now())
  const quietSince = state?.quietSince

  useEffect(() => {
    if (quietSince === undefined) return
    const tick = () => {
      setNow(Date.now())
    }
    const first = window.setTimeout(tick, 0)
    const timer = window.setInterval(tick, 30_000)

    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [quietSince])

  const repeat = state?.paused ? undefined : state?.repeat

  if (!repeat && !state?.organizeSteps && quietSince === undefined) return null

  return (
    <div role="status" className="flex flex-col items-end gap-0.5 px-3 pb-1 text-xs text-secondary">
      {state?.organizeSteps && <span>{t('A checklist can help organize the next steps.')}</span>}
      {repeat && (
        <span>{t('The bot repeated this action {count}×', { count: String(repeat.count) })}</span>
      )}
      {quietSince !== undefined && (
        <span>
          {t('A tool has been running with no output for {minutes} min. You can stop it.', {
            minutes: String(quietMinutes(quietSince, now)),
          })}
        </span>
      )}
    </div>
  )
}

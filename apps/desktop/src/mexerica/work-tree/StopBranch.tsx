import { useEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

/** Asks before stopping several at once, and says how many. */
export function StopBranch({
  running,
  onStop,
  onCancel,
}: {
  running: number
  onStop: () => void
  onCancel: () => void
}) {
  const stop = useRef<HTMLButtonElement>(null)

  useEffect(() => stop.current?.focus(), [])

  return (
    <div
      role="group"
      aria-label={t('Stop everything in here?')}
      className="mb-1.5 ms-5 me-1 rounded-lg border border-main bg-surface p-3 text-[12.5px]"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel()
      }}
    >
      <p className="font-semibold text-main">{t('Stop everything in here?')}</p>
      <p className="mt-0.5 text-secondary">
        {running === 1
          ? t('1 task stops. What is done stays.')
          : t('{count} tasks stop. What is done stays.', { count: running })}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button ref={stop} size="sm" variant="destructive" onClick={onStop}>
          {t('Stop all|tasks')}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t('Cancel')}
        </Button>
      </div>
    </div>
  )
}

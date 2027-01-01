import { useEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { tasksStopText } from './tasksStopText'

/** Asks before a stop, in place, and says what it does. */
export function StopConfirm({
  title,
  text,
  action,
  onStop,
  onCancel,
}: {
  title: string
  text: string
  action: string
  onStop: () => void
  onCancel: () => void
}) {
  const stop = useRef<HTMLButtonElement>(null)

  useEffect(() => stop.current?.focus(), [])

  return (
    <div
      role="group"
      aria-label={title}
      className="mb-1.5 ms-5 me-1 rounded-lg border border-main bg-surface p-3 text-[12.5px]"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel()
      }}
    >
      <p className="font-semibold text-main">{title}</p>
      <p className="mt-0.5 text-secondary">{text}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button ref={stop} size="sm" variant="destructive" onClick={onStop}>
          {action}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t('Cancel')}
        </Button>
      </div>
    </div>
  )
}

/** Asks before stopping several at once, and says how many. */
export const StopBranch = ({
  running,
  onStop,
  onCancel,
}: {
  running: number
  onStop: () => void
  onCancel: () => void
}) => (
  <StopConfirm
    title={t('Stop everything in here?')}
    text={tasksStopText(running)}
    action={t('Stop all|tasks')}
    onStop={onStop}
    onCancel={onCancel}
  />
)

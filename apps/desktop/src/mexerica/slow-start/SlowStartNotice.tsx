// The calm notice under a wait with no sign of life, and its two ways out (MEP-1796).
import { Clock } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

export function SlowStartNotice({
  open,
  onStopAndSwitch,
  onKeepWaiting,
}: {
  open: boolean
  /** Absent when the message cannot be given back or the AI cannot be changed here. */
  onStopAndSwitch?: () => void
  /** Absent for someone who only reads the conversation. */
  onKeepWaiting?: () => void
}) {
  const text = t('The AI is taking a while to start.')

  return (
    <>
      {/* Always mounted, so a screen reader hears the sentence once, when it appears. */}
      <span className="sr-only" role="status">
        {open ? text : ''}
      </span>
      <div className="t-collapse" data-open={String(open)}>
        <div className="t-collapse-inner">
          {open && (
            <div
              data-slow-start=""
              className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line-control/70 bg-surface-muted px-3 py-2"
            >
              <p
                aria-hidden="true"
                className="flex min-w-0 flex-1 basis-56 items-start gap-2 text-[13px] leading-[1.5] text-secondary"
              >
                <Clock className="mt-0.5 size-3.5 shrink-0 text-tertiary" />
                <span className="min-w-0">{text}</span>
              </p>
              {(onStopAndSwitch || onKeepWaiting) && (
                <div className="flex flex-wrap gap-2">
                  {onStopAndSwitch && (
                    <Button size="xs" variant="secondary" onClick={onStopAndSwitch}>
                      {t('Stop and switch AI')}
                    </Button>
                  )}
                  {onKeepWaiting && (
                    <Button size="xs" variant="ghost" onClick={onKeepWaiting}>
                      {t('Keep waiting')}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

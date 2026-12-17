import clsx from 'clsx'

import { Button } from '../../components/ui/button'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { sky } from './copy.ts'

import type { HudTone, HudView } from './hud-view.ts'

const LINE: Record<HudTone, string> = {
  neutral: 'bg-line-control',
  brand: 'bg-line-brand',
  attention: 'bg-status-attention',
  warning: 'bg-status-warning',
  danger: 'bg-status-danger',
}
const DOT: Record<HudTone, string> = { ...LINE, neutral: 'bg-line-focus' }

export function HudHeader({
  view,
  onPress,
  inkCount = 0,
  onClearInk,
}: {
  view: HudView
  onPress: () => void
  inkCount?: number
  onClearInk?: () => void
}) {
  const stop = view.headerAction === 'stop'

  return (
    <header className="flex min-h-[57px] items-center gap-3 px-3 py-2">
      <span className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-avatar-sand">
        <MexeriquinhaImage
          art="berga"
          state={view.mascot}
          animate={view.mascot === 'trabalhando'}
          size={36}
          className="size-9 object-contain"
        />
        <span
          aria-hidden
          className={clsx(
            'absolute -bottom-0.5 -right-0.5 size-[11px] rounded-full border-2 border-surface-sheet',
            DOT[view.tone],
          )}
        />
      </span>
      <div role="status" aria-live="polite" className="min-w-0 flex-1">
        <p className="text-[13.5px] font-bold leading-5 text-main">{view.title}</p>
        {view.subtitle && <p className="text-[12px] leading-4 text-secondary">{view.subtitle}</p>}
      </div>
      {stop && onClearInk && inkCount > 0 && (
        <Button
          variant="secondary"
          size="sm"
          className="h-[30px] shrink-0 self-start"
          onClick={() => onClearInk()}
        >
          {sky('Clear drawings')}
        </Button>
      )}
      {/* Same place and size in every state: the way out is never somewhere new. */}
      <Button
        variant="secondary"
        size="sm"
        className="h-[30px] min-w-[70px] shrink-0 self-start"
        onClick={() => onPress()}
      >
        {stop && <span aria-hidden className="size-2.5 rounded-[3px] bg-status-danger" />}
        {sky(stop ? 'Stop' : 'Close')}
      </Button>
    </header>
  )
}

/** The thin line of state under the header: its colour is the tone, and it pulses while running. */
export function HudLine({ view }: { view: HudView }) {
  return (
    <div
      aria-hidden
      data-running={view.running}
      className={clsx(
        'mx-3 h-0.5 rounded-full',
        LINE[view.tone],
        view.running && 'animate-pulse motion-reduce:animate-none',
      )}
    />
  )
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { ChevronDown, ChevronUp, Mic, MonitorUp, Pause, Play, Square, X } from 'lucide-react'
import { useRef } from 'react'

import { Button } from '../../components/ui/button'
import { ProgressWheel } from '../delegation-card/ProgressWheel'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { sky } from './copy.ts'
import { WatchStop } from './WatchCard'
import { JobResults } from './JobResults'
import { PointButton } from './PointButton'
import { useClickGuard } from './useClickGuard.ts'

import type { BarFrame, BarMove } from '../../../../../packages/skyberga/src/bar.ts'
import type { BarView } from './bar-view.ts'
import type { HudTone } from './hud-view.ts'
import type { PointerEvent, ReactNode, RefObject } from 'react'

const DOT: Record<HudTone, string> = {
  neutral: 'bg-line-focus',
  brand: 'bg-action-primary',
  attention: 'bg-status-attention',
  warning: 'bg-status-warning',
  danger: 'bg-status-danger',
}
/** Moving less than this is a click, or half of a double click. */
const DRAG_PX = 4

/** Dragging: the page tells main when it starts, moves and ends, and main follows the pointer. */
function useDrag(onMove: (move: BarMove) => void) {
  const from = useRef<{ x: number; y: number; moving: boolean } | null>(null)
  const end = () => {
    if (from.current?.moving) onMove('end')
    from.current = null
  }

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0 || (event.target as Element).closest('button, input, a')) return
      event.currentTarget.setPointerCapture(event.pointerId)
      from.current = { x: event.screenX, y: event.screenY, moving: false }
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const start = from.current

      if (!start) return
      if (!start.moving) {
        if (Math.hypot(event.screenX - start.x, event.screenY - start.y) < DRAG_PX) return
        start.moving = true
        onMove('start')
      }
      onMove('move')
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
    onDoubleClick(event: { target: EventTarget }) {
      if (!(event.target as Element).closest('button, input, a')) onMove('home')
    },
  }
}

export type SkybergaBarProps = {
  view: BarView
  small: boolean
  open: boolean
  frame: BarFrame
  resuming: boolean
  onPause: () => void
  onResume: () => void
  onEnd: () => void
  onOpen: (open: boolean) => void
  onMove: (move: BarMove) => void
  /** Starts pointing, from the small bar. In full, the line below has it. */
  onPoint?: () => void
  onWatchStop?: () => void
  watchStatus?: string
  /** The conversation, or what the person has to answer. */
  children?: ReactNode
}

type ActionProps = SkybergaBarProps & {
  clickCounts: () => boolean
  /** What the button was when the clicks in a row going on now began. */
  beganRef: RefObject<BarView['action']>
}

function Action({ view, small, resuming, onPause, onResume, clickCounts, beganRef }: ActionProps) {
  if (!view.action) return null
  const resume = view.action === 'resume'
  const Icon = resume ? Play : Pause
  const label = sky(resume ? 'Continue' : 'Pause')

  return (
    <Button
      data-bar-action={view.action}
      size={small ? 'icon-sm' : 'sm'}
      variant={resume && !small ? 'primary' : 'secondary'}
      aria-label={label}
      title={label}
      disabled={resume && (!view.canResume || resuming)}
      // Pause and Continue share the place: Pause counts at once, Continue after a moment.
      onKeyDown={(event) => {
        if (event.repeat) event.preventDefault()
      }}
      onMouseDown={(event) => {
        if (event.detail === 1) beganRef.current = view.action
      }}
      onClick={(event) => {
        if (resume) {
          // What is being typed may be a password, so no key continues.
          if (view.byHand && event.detail === 0) return
          // Clicks in a row that paused never continue. A key press has no detail.
          if (clickCounts() && (event.detail === 0 || beganRef.current === 'resume')) onResume()

          return
        }
        // The second click of a double click on Continue.
        if (event.detail > 1 && !clickCounts()) return
        beganRef.current = 'pause'
        onPause()
      }}
    >
      <Icon aria-hidden size={14} />
      {!small && label}
    </Button>
  )
}

function OnAir({ icon: Icon, label }: { icon: typeof Mic; label: string }) {
  return (
    <span role="img" aria-label={label} title={label} className="shrink-0 text-action-primary">
      <Icon aria-hidden size={13} />
    </span>
  )
}

function Words({ view, small }: Pick<SkybergaBarProps, 'view' | 'small'>) {
  return (
    <div role="status" aria-live="polite" className="min-w-0 flex-1">
      <p className="flex items-center gap-1.5 text-[13px] font-bold leading-[17px] text-main">
        {view.wheel ? (
          <ProgressWheel statuses={view.wheel} className="size-4" />
        ) : (
          <span
            aria-hidden
            className={clsx(
              'size-2 shrink-0 rounded-full',
              DOT[view.tone],
              view.running && 'animate-pulse motion-reduce:animate-none',
            )}
          />
        )}
        <span data-bar-title className={small ? 'whitespace-nowrap' : 'break-words'}>
          {small ? view.short : view.title}
        </span>
        {view.onAir.mic && <OnAir icon={Mic} label={sky('Sending your microphone')} />}
        {view.onAir.screen && <OnAir icon={MonitorUp} label={sky('Sending your screen')} />}
      </p>
      {!small && view.detail && (
        // What the person has to do is never cut short.
        <p
          className={clsx(
            'break-words text-[12px] leading-4 text-secondary',
            !view.attention && 'line-clamp-2',
          )}
        >
          {view.detail}
        </p>
      )}
      {!small && view.results.length > 0 && <JobResults results={view.results} />}
      {!small && view.left && (
        <p data-bar-left className="break-words text-[12px] leading-4 text-main">
          {view.left}
        </p>
      )}
      {!small && view.warning && (
        <p data-bar-warning className="break-words text-[12px] leading-4 text-main">
          {view.warning}
        </p>
      )}
      {!small && view.back && (
        <p data-bar-back className="break-words text-[12px] leading-4 text-secondary">
          {view.back}
        </p>
      )}
    </div>
  )
}

/**
 * The bar at the top of the screen: what Skyberga is doing, what it needs, and Pause or Continue.
 * Around a camera, the face and the buttons go to its sides and the words below it.
 */
export function SkybergaBar(props: SkybergaBarProps) {
  const { view, small, open, frame, onEnd, onOpen, onPoint, onWatchStop, children } = props
  const drag = useDrag(props.onMove)
  // Kept here, not in the button, which is drawn again when the bar changes size.
  const clickCounts = useClickGuard(`${view.action ?? ''}/${String(view.canResume)}`)
  const beganRef = useRef<BarView['action']>(null)
  const action = <Action {...props} clickCounts={clickCounts} beganRef={beganRef} />
  const { notch, home } = frame
  const end = sky(view.end === 'stop' ? 'Stop' : 'Close')
  const End = view.end === 'stop' ? Square : X
  const face = (
    <span
      key={view.mascot}
      className="skyberga-bar-in flex size-7 shrink-0 items-center justify-center rounded-full bg-avatar-sand"
    >
      <MexeriquinhaImage
        art="berga"
        state={view.mascot}
        animate={view.mascot === 'trabalhando'}
        size={28}
        className="size-7 object-contain"
      />
    </span>
  )
  const buttons = !small && (
    <>
      <Button
        data-bar-end
        size="icon-sm"
        variant="secondary"
        aria-label={end}
        title={end}
        onClick={onEnd}
      >
        <End aria-hidden size={13} />
      </Button>
      <Button
        size="icon-sm"
        variant="secondary"
        aria-expanded={open}
        aria-label={sky(open ? 'Show less' : 'Show more')}
        title={sky(open ? 'Show less' : 'Show more')}
        onClick={() => onOpen(!open)}
      >
        {open ? <ChevronUp aria-hidden size={14} /> : <ChevronDown aria-hidden size={14} />}
      </Button>
    </>
  )

  return (
    <section
      role="region"
      aria-label={sky('Skyberga')}
      data-skyberga-bar={small ? 'small' : open ? 'open' : 'full'}
      data-tone={view.tone}
      className={clsx(
        'border border-line-control bg-surface-raised font-sans text-main',
        home ? 'rounded-b-[14px] border-t-0' : 'rounded-[14px]',
        small ? 'w-max' : 'w-[440px]',
      )}
    >
      <div
        {...drag}
        title={sky('Drag to move. Double-click to go back to the top.')}
        className="cursor-grab touch-none select-none px-2.5 py-1.5 active:cursor-grabbing"
      >
        {notch && (
          <div
            data-bar-notch
            className="-mt-1.5 flex items-center justify-between"
            style={{ height: notch.height, minWidth: notch.width + 88 }}
          >
            {face}
            <span className="flex gap-1.5">{small ? action : buttons}</span>
          </div>
        )}
        <div
          key={small ? 'small' : 'full'}
          className="skyberga-bar-in flex min-w-0 items-center gap-2"
        >
          {!notch && face}
          <Words view={view} small={small} />
          {small && onPoint && <PointButton onPoint={onPoint} />}
          {onWatchStop && <WatchStop stop={onWatchStop} status={props.watchStatus} />}
          {!(notch && small) && action}
          {!notch && buttons}
        </div>
        {!small && view.said && (
          <p
            data-bar-said={view.said.who}
            className="mt-1 line-clamp-2 break-words text-[12px] leading-4 text-secondary"
          >
            <span className="font-semibold text-main">
              {sky(view.said.who === 'user' ? 'You|caption' : 'Skyberga|caption')}:{' '}
            </span>
            {view.said.text}
          </p>
        )}
      </div>
      {children}
    </section>
  )
}

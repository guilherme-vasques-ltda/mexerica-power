// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Mic, MonitorUp, Square, X } from 'lucide-react'
import { useRef } from 'react'

import { BarAction } from './BarAction'
import { BarLines } from './BarLines'
import { atRest, inCard } from './bar-view.ts'
import { sky } from './copy.ts'
import { PillFace } from './PillFace'
import { PillInput } from './PillInput'
import { useClickGuard } from './useClickGuard.ts'
import { useDrag } from './useDrag.ts'
import { usePillWidth } from './usePillWidth.ts'
import { WatchStop } from './WatchCard'

import type { BarMove } from '../../../../../packages/skyberga/src/bar.ts'
import type { BarView } from './bar-view.ts'
import type { VoiceLevels } from './PillFace'
import type { PillInputProps } from './PillInput'
import type { ReactNode } from 'react'

export type SkybergaBarProps = {
  view: BarView
  small: boolean
  open: boolean
  resuming: boolean
  onPause: () => void
  onResume: () => void
  onEnd: () => void
  onOpen: (open: boolean) => void
  onMove: (move: BarMove) => void
  /** What is written in the pill while it is open. */
  input: PillInputProps
  levels?: VoiceLevels
  /** Hold to talk, where this computer has it. It stays on the page for as long as it is held. */
  mic?: ReactNode
  onWatchStop?: () => void
  watchStatus?: string
  /** The conversation, or what the person has to answer. */
  children?: ReactNode
}

const ROUND =
  'flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none transition-transform ' +
  'active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-line-focus motion-reduce:transition-none'

function OnAir({ icon: Icon, label }: { icon: typeof Mic; label: string }) {
  return (
    <span role="img" aria-label={label} title={label} className="shrink-0 text-action-primary">
      <Icon aria-hidden size={13} />
    </span>
  )
}

/** In reach in every state with something to stop, also while the person writes. */
function EndButton({ view, onEnd }: Pick<SkybergaBarProps, 'view' | 'onEnd'>) {
  const stop = view.end === 'stop'
  const label = sky(stop ? 'Stop' : 'Close')
  const stoppedRef = useRef(false)

  return (
    <button
      type="button"
      data-bar-end
      aria-label={label}
      title={label}
      // Pressing is enough: the pill may change under the pointer before the button comes up.
      onPointerDown={({ button }) => {
        stoppedRef.current = stop && button === 0
        if (stoppedRef.current) onEnd()
      }}
      // The click of that press is no second one, also when the button says Close by then.
      onClick={({ detail }) => {
        if (detail === 0 || !stoppedRef.current) onEnd()
        stoppedRef.current = false
      }}
      className={clsx(
        ROUND,
        stop ? 'skyberga-stop' : 'bg-surface-sunken text-secondary hover:text-main',
      )}
    >
      {stop ? <Square aria-hidden size={11} fill="currentColor" /> : <X aria-hidden size={15} />}
    </button>
  )
}

/**
 * Skyberga at the top of the screen: one pill with her face, what she is doing and Stop, and under
 * it a card only when there is more to read, to answer or to choose.
 */
export function SkybergaBar(props: SkybergaBarProps) {
  const { view, small, open, onOpen, onWatchStop, mic, children } = props
  const drag = useDrag(props.onMove)
  // Kept here, not in the button, which is drawn again when it changes place.
  const clickCounts = useClickGuard(`${view.action ?? ''}/${String(view.canResume)}`)
  const beganRef = useRef<BarView['action']>(null)
  const action = (
    <BarAction
      view={view}
      resuming={props.resuming}
      onPause={props.onPause}
      onResume={props.onResume}
      clickCounts={clickCounts}
      beganRef={beganRef}
    />
  )
  const rests = atRest(view) && !view.attention
  // One width for as long as there is something to stop: Stop is pressed where it was seen.
  const stays = view.end === 'stop' && !atRest(view)
  const { slot, row } = usePillWidth()
  const detail = !small && !view.attention && !inCard(view) && view.detail

  return (
    <section
      role="region"
      aria-label={sky('Skyberga')}
      data-skyberga-bar={small ? 'small' : open ? 'open' : 'full'}
      data-phase={view.phase}
      data-tone={view.tone}
      className="flex flex-col items-center gap-1.5 font-sans text-[13px] text-main"
    >
      <div ref={slot} className="flex justify-center">
        <div
          {...drag}
          title={open ? undefined : sky('Drag to move. Double-click to go back to the top.')}
          className="skyberga-pill h-9 touch-none select-none rounded-full border bg-surface-raised"
        >
          <div
            ref={row}
            className={clsx(
              'flex h-full items-center gap-2 ps-0.5',
              '[&>button:last-child:not([data-bar-say])]:me-[3px] [&>:is([data-bar-say],[role=img]):last-child]:me-3',
              stays ? 'w-[362px]' : 'w-max max-w-[362px]',
            )}
          >
            <PillFace view={view} levels={props.levels} />
            {open ? (
              <PillInput {...props.input} />
            ) : (
              <button
                type="button"
                data-bar-say
                aria-expanded={false}
                onClick={() => onOpen(true)}
                className="flex h-[34px] min-w-0 grow items-center leading-[34px] gap-2 whitespace-nowrap outline-none focus-visible:underline focus-visible:shadow-none"
              >
                <b
                  data-bar-title
                  className="skyberga-bar-in max-w-[180px] shrink-0 truncate font-bold"
                  key={view.short}
                >
                  {view.short}
                </b>
                {detail && (
                  <span data-bar-detail title={detail} className="truncate text-secondary">
                    {detail}
                  </span>
                )}
              </button>
            )}
            {view.onAir.mic && <OnAir icon={Mic} label={sky('Sending your microphone')} />}
            {view.hears && !mic && <OnAir icon={Mic} label={sky('Microphone open')} />}
            {view.onAir.screen && <OnAir icon={MonitorUp} label={sky('Sending your screen')} />}
            {onWatchStop && <WatchStop stop={onWatchStop} status={props.watchStatus} />}
            {view.action === 'resume' && action}
            {mic}
            {(!rests || view.end === 'close') && <EndButton view={view} onEnd={props.onEnd} />}
          </div>
        </div>
      </div>
      <span role="status" aria-live="polite" className="sr-only">
        {[view.title, view.detail].filter(Boolean).join('. ')}
      </span>
      <div data-bar-card className="skyberga-card">
        {!small && <BarLines view={view} />}
        {open && (view.action === 'pause' || !rests) && (
          <div className="flex justify-end gap-2 px-3 pt-2.5 empty:hidden">
            {view.action === 'pause' && !rests && action}
          </div>
        )}
        {children}
      </div>
    </section>
  )
}

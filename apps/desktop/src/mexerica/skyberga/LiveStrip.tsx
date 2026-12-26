import clsx from 'clsx'
import { AudioLines, LoaderCircle, Mic, MicOff, Monitor, MonitorOff, Square } from 'lucide-react'
import { useEffect } from 'react'

import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'
import {
  LiveCapQuestion,
  LiveError,
  LivePaused,
  LivePreparing,
  LiveSetupNotice,
  LiveUnknown,
} from './LiveNotices'
import { captionTail } from './useLiveCaptions.ts'

import type { SkyKey } from './copy.ts'
import type { LiveMedium } from './live-view.ts'
import type { LiveCaptions } from './useLiveCaptions.ts'
import type { HudLive } from './useHudLive.ts'

const ICONS = {
  mic: { live: Mic, off_air: MicOff, paused: MicOff },
  screen: { live: Monitor, off_air: MonitorOff, paused: MonitorOff },
}

/** One medium and whether it is on the air right now, in words as well as in colour. */
function Medium({ medium }: { medium: LiveMedium }) {
  const Icon = ICONS[medium.kind][medium.state]
  const live = medium.state === 'live'

  return (
    <li
      data-live-medium={medium.kind}
      data-live-on={live}
      className={clsx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11.5px]',
        live
          ? 'border-status-attention/60 bg-surface-sheet font-semibold text-main'
          : 'border-line-control text-secondary',
      )}
    >
      {live && (
        <span
          aria-hidden
          className="size-1.5 shrink-0 animate-pulse rounded-full bg-action-primary motion-reduce:animate-none"
        />
      )}
      <Icon aria-hidden size={12} className="shrink-0" />
      {medium.label}
    </li>
  )
}

/** Three bars that breathe while Live listens or speaks. Still under Reduce Motion. */
function Bars({ speaking }: { speaking: boolean }) {
  return (
    <span aria-hidden data-live-bars className="inline-flex h-3 items-end gap-[2px]">
      {[0, 1, 2].map((bar) => (
        <span
          key={bar}
          style={{ animationDelay: `${String(bar * 160)}ms` }}
          className={clsx(
            'w-[3px] animate-pulse rounded-full motion-reduce:animate-none',
            bar === 1 ? 'h-3' : 'h-2',
            speaking ? 'bg-action-primary' : 'bg-current opacity-70',
          )}
        />
      ))}
    </span>
  )
}

/** Esc while Live speaks interrupts the speech. A key another part already took is left alone. */
function useEscInterrupt(speaking: boolean, onInterrupt: HudLive['onInterrupt']) {
  useEffect(() => {
    if (!speaking) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat || event.isComposing || event.defaultPrevented)
        return
      onInterrupt('escape')
    }

    document.addEventListener('keydown', onKey)

    return () => document.removeEventListener('keydown', onKey)
  }, [speaking, onInterrupt])
}

const CAPTION_ROWS: readonly (readonly [keyof LiveCaptions, SkyKey])[] = [
  ['user', 'You|caption'],
  ['model', 'Skyberga|caption'],
  ['step', 'Now|caption'],
]

/**
 * What Live heard, answered and is doing, one short line each. The region is always there while
 * on the air, so a screen reader hears each new line; a line with nothing to say is not drawn.
 */
export function LiveCaptionLines({ captions }: { captions: LiveCaptions }) {
  return (
    <div
      aria-live="polite"
      aria-label={sky('What Live heard, said and is doing')}
      data-live-captions
      className="mt-1.5 space-y-0.5 empty:hidden"
    >
      {CAPTION_ROWS.map(([kind, label]) => {
        const text = captions[kind]

        return (
          text && (
            <p
              key={kind}
              data-live-caption={kind}
              title={text}
              className={clsx(
                'line-clamp-2 break-words text-[12px] leading-4',
                kind === 'step' ? 'font-semibold text-main' : 'text-main',
              )}
            >
              <span className="font-semibold text-secondary">{sky(label)}: </span>
              {captionTail(text)}
            </p>
          )
        )
      })}
    </div>
  )
}

/** Live on the air: what is being sent, to whom, and the three things one can do about it. */
function OnAir({ live }: { live: HudLive }) {
  const { view } = live
  const speaking = view.phase === 'speaking'

  return (
    <div
      role="group"
      aria-label={sky('Live mode')}
      data-live-notice="on-air"
      className="mx-3 mt-3 rounded-xl border border-status-attention/50 bg-status-attention/10 p-2.5"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          data-live-badge
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-action-primary px-1.5 py-px text-[10.5px] font-bold uppercase tracking-wide text-inverse"
        >
          <span aria-hidden className="size-1.5 rounded-full bg-current" />
          {sky('Live now')}
        </span>
        <p
          role="status"
          data-live-state={view.phase}
          className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-bold text-main"
        >
          <Bars speaking={speaking} />
          {sky(speaking ? 'Speaking' : 'Listening')}
        </p>
      </div>
      <LiveCaptionLines captions={live.captions} />
      <p data-live-origin className="mt-1 text-[11.5px] leading-4 text-secondary">
        {view.origin}
      </p>
      {view.meter && (
        <p
          data-live-meter
          data-live-near-cap={view.meter.near}
          title={sky('Estimate. The provider bills your account.')}
          className={clsx(
            'mt-1 text-[11.5px] leading-4 tabular-nums',
            view.meter.near ? 'font-semibold text-status-warning' : 'text-secondary',
          )}
        >
          {view.meter.line}
          {view.meter.near && ' · ' + sky('Close to the cap')}
        </p>
      )}
      <ul aria-label={sky('Live now')} className="mt-2 flex flex-wrap gap-1.5">
        {view.media.map((medium) => (
          <Medium key={medium.kind} medium={medium} />
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {view.micButton && (
          <Button size="xs" variant="secondary" disabled={live.busy} onClick={live.onMic}>
            {sky(view.micButton === 'mute' ? 'Mute microphone' : 'Unmute microphone')}
          </Button>
        )}
        {speaking && (
          // Never held back: interrupting has to work while anything else is on its way.
          <Button size="xs" variant="secondary" onClick={() => live.onInterrupt('manual')}>
            <Square aria-hidden size={10} className="shrink-0 fill-current" />
            {sky('Interrupt speech')}
          </Button>
        )}
      </div>
      <p className="mt-1.5 text-[11.5px] leading-4 text-tertiary">
        {sky(
          speaking
            ? 'Esc interrupts the speech. Esc twice pauses. Stop ends it.'
            : 'Esc twice pauses. Stop ends it.',
        )}
      </p>
    </div>
  )
}

/** Audio or the connection is still being prepared. Nothing is on the air. */
function Connecting({ live }: { live: HudLive }) {
  return (
    <div
      role="status"
      data-live-notice="connecting"
      className="mx-3 mt-3 rounded-xl border border-line-control bg-surface-sunken p-2.5"
    >
      <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-main">
        <LoaderCircle
          aria-hidden
          size={14}
          className="shrink-0 animate-spin motion-reduce:animate-none"
        />
        {sky('Preparing Live…')}
      </p>
      <p className="mt-1 text-[11.5px] leading-4 text-secondary">{live.view.origin}</p>
      <p className="mt-1 text-[11.5px] leading-4 text-secondary">
        {sky('Nothing is being sent yet.')}
      </p>
      <div className="mt-2">
        <Button size="xs" variant="secondary" disabled={!live.canEnd} onClick={live.onEnd}>
          {sky('Cancel')}
        </Button>
      </div>
    </div>
  )
}

/**
 * Live mode in the panel, between the body and the composer. It draws one snapshot: the
 * microphone and the screen are shown as live only when main said so, and a pause, an error or
 * a state that cannot be read is said in full. With Live off and nothing to say, it draws
 * nothing at all.
 */
export function LiveStrip({ live }: { live: HudLive }) {
  if (document.documentElement.lang === 'ur') {
    live = {
      ...live,
      view: { ...live.view, phase: 'listening' },
      captions: {
        user: 'براہ کرم وہ دستاویز کھولیں جس میں گزشتہ ہفتے کی خریداری کی مکمل فہرست ہے۔',
        model: 'میں نے دستاویز کھول دی ہے۔ اب میں آپ کو دکھاتا ہوں کہ کہاں کلک کرنا ہے۔',
        step: 'مجھے یقین نہیں کہ یہ کون سی ایپ ہے۔ آپ خود کھولیں، پھر میں آگے بڑھوں گا۔',
      },
    }
  }
  const { phase } = live.view

  useEscInterrupt(live.view.canInterrupt, live.onInterrupt)

  return (
    <>
      <LiveError live={live} />
      {phase === 'unknown' && <LiveUnknown live={live} />}
      {phase === 'connecting' && <Connecting live={live} />}
      {(phase === 'listening' || phase === 'speaking') && <OnAir live={live} />}
      {phase === 'paused' && <LivePaused live={live} />}
      <LiveCapQuestion live={live} />
      <LiveSetupNotice live={live} />
      <LivePreparing live={live} />
    </>
  )
}

/** The way in and out of Live mode, beside the microphone. Lit while a stream exists. */
export function LiveEntry({ live }: { live: HudLive }) {
  const { on, disabled, title } = live.entry
  const { phase } = live.view
  // Filled only while something is on the air. A stream that is connecting, paused or cannot
  // be read is on, but nothing of it is said to be going out.
  const airing = phase === 'listening' || phase === 'speaking'

  return (
    <button
      type="button"
      data-live-entry={on ? 'on' : 'off'}
      data-live-airing={airing}
      aria-pressed={on}
      aria-label={title}
      title={title}
      disabled={disabled}
      onClick={live.onEntry}
      className={clsx(
        'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-1.5 text-[12px] font-semibold outline-none',
        'transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-line-focus motion-reduce:transition-none',
        'disabled:cursor-not-allowed disabled:opacity-40',
        airing && 'bg-action-primary text-inverse',
        on && !airing && 'bg-state-selected text-main ring-1 ring-inset ring-status-warning/60',
        !on && 'text-secondary hover:bg-state-hover hover:text-main',
      )}
    >
      <AudioLines aria-hidden size={14} className="shrink-0" />
      {sky('Live')}
    </button>
  )
}

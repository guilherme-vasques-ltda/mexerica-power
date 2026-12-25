import clsx from 'clsx'
import { ArrowUp, Cloud, KeyRound, Mic, Orbit, Route, ShieldCheck, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'

import { sky } from './copy.ts'
import { LiveEntry } from './LiveStrip'
import { ModeToggle } from './ModeToggle'

import type { HudJev } from './jev-view.ts'
import type { SkybergaMode } from './mode.ts'
import type { HudLive } from './useHudLive.ts'
import type { KeyboardEvent, PointerEvent, Ref } from 'react'

/** A press shorter than this is a tap, not a hold: nothing is recorded. */
export const HOLD_TO_TALK_MS = 250

const HINT_MS = 2000
const ICON_BUTTON =
  'inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg outline-none ' +
  'transition-colors duration-150 motion-reduce:transition-none focus-visible:ring-1 focus-visible:ring-line-focus ' +
  'disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40'
const JEV_ICONS = {
  cloud: Cloud,
  key: KeyRound,
  route: Route,
  spark: Sparkles,
  orbit: Orbit,
  shield: ShieldCheck,
}

/** Whether the pointer is off where the button was on the screen when it was pressed. */
type SlidOff = (event: PointerEvent) => boolean

/**
 * The panel shrinks under a still pointer when a notice above goes away, and takes the button
 * with it. Only the hand moving off counts, so this is measured on the screen, from the press.
 */
function slidOffFrom(press: PointerEvent): SlidOff {
  const box = press.currentTarget.getBoundingClientRect()
  const x = press.screenX - press.clientX
  const y = press.screenY - press.clientY

  return ({ screenX, screenY }) =>
    screenX < box.left + x ||
    screenX > box.right + x ||
    screenY < box.top + y ||
    screenY > box.bottom + y
}

/** Push to talk, wired by the host to the transcription Mexerica already has. */
export type HudVoice = {
  /** False when no voice is set up in Settings › Voice. */
  available: boolean
  recording: boolean
  onStart: () => void
  /**
   * Called exactly once for every `onStart`. `keep` is false for a tap and for a hold that was
   * interrupted rather than released: the host throws the recording away.
   */
  onStop: (keep: boolean) => void
}

/**
 * Push to talk. Every start gets exactly one stop, whatever ends the hold. Letting go keeps the
 * recording if the hold was long enough; anything else that ends it (letting go off the button, focus
 * leaving, the panel hidden, the pointer taken away, voice turned off, the panel closing) throws
 * it away.
 */
function MicButton({
  voice,
  now,
  taken = false,
}: {
  voice?: HudVoice
  now: () => number
  /** Live mode has the microphone: push to talk waits, and a hold in course is thrown away. */
  taken?: boolean
}) {
  // The hold in progress, with the stop of the voice that started it.
  const held = useRef<{ at: number; stop: HudVoice['onStop'] } | null>(null)
  const slidOff = useRef<SlidOff | null>(null)
  const [hint, setHint] = useState(false)
  const available = !taken && (voice?.available ?? false)
  const idle = taken ? 'The microphone is with Live mode' : 'Turn voice on in Settings › Voice'

  useEffect(() => {
    if (!hint) return
    const timer = setTimeout(() => setHint(false), HINT_MS)

    return () => clearTimeout(timer)
  }, [hint])

  function start() {
    if (!voice || !available || held.current) return
    held.current = { at: now(), stop: voice.onStop }
    voice.onStart()
  }

  /** Ends the hold once. Only a release can keep what was said. */
  function end(released: boolean) {
    const hold = held.current

    if (!hold) return
    const keep = released && now() - hold.at >= HOLD_TO_TALK_MS

    held.current = null
    hold.stop(keep)
    if (released && !keep) setHint(true)
  }

  // An interrupted recording is thrown away, never sent on as if the person had let go.
  const cancel = useCallback(() => {
    const hold = held.current

    held.current = null
    hold?.stop(false)
  }, [])

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') cancel()
    }

    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', onHidden)

    return () => {
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', onHidden)
      // The panel closed with the key or the button still down.
      cancel()
    }
  }, [cancel])

  useEffect(() => {
    if (!available) cancel()
  }, [available, cancel])

  return (
    <span className="relative inline-flex">
      {hint && (
        <span
          role="status"
          className="absolute bottom-full right-0 mb-1 whitespace-nowrap rounded-md bg-surface-sunken px-2 py-1 text-[11.5px] text-main"
        >
          {sky('Hold to talk')}
        </span>
      )}
      <button
        type="button"
        aria-label={sky('Hold to talk')}
        aria-pressed={voice?.recording ?? false}
        aria-disabled={!available}
        title={sky(available ? 'Hold to talk' : idle)}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          slidOff.current = slidOffFrom(event)
          start()
        }}
        onPointerUp={(event) => {
          if (slidOff.current?.(event)) cancel()
          else end(true)
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onBlur={cancel}
        onKeyDown={(event) => {
          if (event.key === ' ' && !event.repeat) start()
        }}
        onKeyUp={(event) => {
          if (event.key === ' ') end(true)
        }}
        className={clsx(
          ICON_BUTTON,
          voice?.recording
            ? 'bg-state-selected text-status-attention'
            : 'text-secondary hover:bg-state-hover hover:text-main',
        )}
      >
        <Mic aria-hidden size={15} />
      </button>
    </span>
  )
}

/** Where quick decisions come from, always in sight. A click opens its settings. */
function JevChip({ jev, onOpen }: { jev: HudJev; onOpen: () => void }) {
  const Icon = JEV_ICONS[jev.icon]

  return (
    <button
      type="button"
      aria-label={jev.name}
      title={jev.name}
      data-failing={jev.failing}
      onClick={onOpen}
      className={clsx(
        'inline-flex h-7 min-w-0 cursor-pointer items-center gap-1 rounded-lg px-1.5 text-[12px] font-medium outline-none',
        'hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus',
        jev.failing ? 'text-status-danger' : 'text-secondary',
      )}
    >
      <Icon aria-hidden size={13} className="shrink-0" />
      <span className="truncate">{jev.label}</span>
    </button>
  )
}

export type HudComposerProps = {
  draft: string
  onDraftChange: (draft: string) => void
  onSend: (text: string) => void
  /** Esc in the field: hand the keyboard back to the app underneath. */
  onReleaseFocus?: () => void
  mode: SkybergaMode
  modeLocked: boolean
  actAllowed: boolean
  onModeChange: (mode: SkybergaMode) => void
  jev: HudJev | null
  onOpenJev: () => void
  voice?: HudVoice
  /** Live mode, when this window has it. Absent, the composer is as it was without Live. */
  live?: HudLive
  now: () => number
  inputRef?: Ref<HTMLInputElement>
}

/**
 * The line to write on and, under it, the three modes on a row of their own, then the source
 * of quick decisions, the microphone and send. Enter here sends the message and nothing else:
 * it never answers an approval.
 */
export function HudComposer({
  draft,
  onDraftChange,
  onSend,
  onReleaseFocus,
  mode,
  modeLocked,
  actAllowed,
  onModeChange,
  jev,
  onOpenJev,
  voice,
  live,
  now,
  inputRef,
}: HudComposerProps) {
  const text = draft.trim()

  function send() {
    if (!text) return
    onSend(text)
    onDraftChange('')
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') onReleaseFocus?.()
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    // A held Enter sends once.
    if (!event.repeat) send()
  }

  return (
    <InputGroup className="surface-raised m-2 rounded-[14px] bg-surface-raised p-2">
      <InputGroupInput
        ref={inputRef}
        type="text"
        value={draft}
        aria-label={sky('Message to Skyberga')}
        placeholder={sky('Ask or tell Skyberga what to do')}
        onChange={(event) => onDraftChange(event.target.value)}
        onKeyDown={onKeyDown}
        className="h-7 w-full px-1 text-[13px] text-main placeholder:text-tertiary"
      />
      <div className="mt-1.5">
        <ModeToggle
          mode={mode}
          locked={modeLocked}
          actAllowed={actAllowed}
          onChange={onModeChange}
        />
      </div>
      <div className="mt-1 flex min-w-0 items-center gap-1.5">
        {jev && <JevChip jev={jev} onOpen={onOpenJev} />}
        <span className="flex-1" />
        {live && <LiveEntry live={live} />}
        <MicButton voice={voice} now={now} taken={live?.entry.on} />
        <Button
          size="icon-sm"
          aria-label={sky('Send')}
          title={sky('Send')}
          disabled={!text}
          onClick={send}
          className="size-7 shrink-0 rounded-lg"
        >
          <ArrowUp aria-hidden size={15} />
        </Button>
      </div>
    </InputGroup>
  )
}

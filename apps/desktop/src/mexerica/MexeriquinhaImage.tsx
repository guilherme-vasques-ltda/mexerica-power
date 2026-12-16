import { useReducedMotion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'

import { mexeriquinhaFrameShift } from './mexeriquinhaRegistration.ts'
import { mexeriquinhaUrl } from './mexeriquinhas.ts'
import { stateFrames } from './mexeriquinhaState.ts'

import type { MexeriquinhaState } from './mexeriquinhaState.ts'
import type React from 'react'

const BLINK = stateFrames('livre').find(({ frame }) => frame === 'piscar')?.ms ?? 160

// How many cycles have started: spreads their first swap (golden-ratio steps), with no randomness.
let started = 0

// Each file is fetched and decoded once for the whole app, so a swap never shows a blank.
const loaded = new Map<string, Promise<void>>()

/** A file that fails to load still lets the cycle run, as the plain <img> would show it; it is
 * not kept, so a later attempt fetches it again. */
function loadFailed(url: string): void {
  loaded.delete(url)
}

function preload(url: string): Promise<void> {
  let ready = loaded.get(url)

  if (!ready) {
    const img = document.createElement('img')

    img.src = url
    ready = img.decode().catch(() => loadFailed(url))
    loaded.set(url, ready)
  }

  return ready
}

/**
 * One Mexeriquinha, drawn as the frame its state shows. `animate` cycles the state's frames;
 * still, it shows the first. With `blinkOnHover`, pointing at a still free face blinks it once.
 * Reduce motion never changes a frame, and a hidden window runs no timer. Only the image
 * re-renders when a frame swaps, and a still image runs no timer at all.
 */
export function MexeriquinhaImage({
  art,
  state,
  animate = false,
  blinkOnHover = false,
  size,
  className,
  style,
}: {
  art: string
  state: MexeriquinhaState
  animate?: boolean
  blinkOnHover?: boolean
  /** The box it is drawn in, in px: picks the file that stays sharp at 2x. */
  size: number
  className?: string
  style?: React.CSSProperties
}) {
  const reduceMotion = useReducedMotion() ?? false
  const steps = stateFrames(state)
  const cycling = animate && !reduceMotion && steps.length > 1
  const cycle = `${art}/${String(size)}/${state}`
  const [shown, setShown] = useState({ cycle, index: 0 })
  const [blinking, setBlinking] = useState(false)
  // The hover blink: whether one is under way, its timer, and whether the image is still mounted.
  const blink = useRef<{ busy: boolean; timer?: ReturnType<typeof setTimeout>; live: boolean }>({
    busy: false,
    live: true,
  })

  useEffect(() => {
    if (!cycling) return
    const frames = stateFrames(state)
    let index = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let ready = false
    let live = true

    const stop = () => {
      clearTimeout(timer)
      timer = undefined
    }
    const schedule = (ms: number) => {
      stop()
      if (document.hidden) return
      timer = setTimeout(() => {
        timer = undefined
        index = (index + 1) % frames.length
        setShown({ cycle, index })
        schedule(frames[index].ms)
      }, ms)
    }
    const onVisibility = () => {
      if (document.hidden) stop()
      else if (ready && timer === undefined) schedule(frames[index].ms)
    }

    // Out of step with its neighbours, so a list of faces does not blink in unison.
    const offset = 0.4 + ((started++ * 0.618034) % 1) * 0.6

    void Promise.all(frames.map(({ frame }) => preload(mexeriquinhaUrl(art, frame, size)))).then(
      () => {
        if (!live) return
        ready = true
        setShown({ cycle, index: 0 })
        schedule(Math.round(frames[0].ms * offset))
      },
    )
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      live = false
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [art, cycle, cycling, size, state])

  useEffect(() => {
    const hover = blink.current

    hover.live = true

    return () => {
      hover.live = false
      clearTimeout(hover.timer)
    }
  }, [])

  const index = cycling && shown.cycle === cycle ? shown.index : 0
  // The index always belongs to this state's frames: a new cycle starts again at 0.
  const still = steps[index].frame
  // A free face blinks once when pointed at, at once, even while it cycles (the Bots list): the
  // blink only covers the frame shown, so the cycle's own timer runs on untouched.
  const canBlink = blinkOnHover && !reduceMotion && state === 'livre'
  const frame = canBlink && blinking ? 'piscar' : still
  const shift = mexeriquinhaFrameShift(art, frame)
  const transform = style?.transform

  const onPointerEnter = () => {
    const hover = blink.current

    if (!canBlink || hover.busy) return
    hover.busy = true
    void preload(mexeriquinhaUrl(art, 'piscar', size)).then(() => {
      if (!hover.live) return
      setBlinking(true)
      hover.timer = setTimeout(() => {
        hover.busy = false
        setBlinking(false)
      }, BLINK)
    })
  }

  return (
    <img
      src={mexeriquinhaUrl(art, frame, size)}
      alt=""
      draggable={false}
      onPointerEnter={blinkOnHover ? onPointerEnter : undefined}
      className={className}
      style={
        shift
          ? {
              ...style,
              transform: `${transform && transform !== 'none' ? `${transform} ` : ''}translateX(${String(shift * 100)}%)`,
            }
          : style
      }
    />
  )
}

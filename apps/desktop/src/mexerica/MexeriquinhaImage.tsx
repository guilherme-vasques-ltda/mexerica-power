import { useReducedMotion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'

import { mexeriquinhaFrameStyle } from './mexeriquinhaRegistration.ts'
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
 * Reduce motion never changes a frame, and neither a hidden window nor a face out of sight runs a
 * timer. Only the image re-renders when a frame swaps, and a still image runs no timer at all.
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
  const image = useRef<HTMLImageElement>(null)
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
    const loop = frames.reduce((sum, { ms }) => sum + ms, 0)
    let index = 0
    // When the frame shown gives way to the next.
    let due = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let ready = false
    let live = true
    let onScreen = true

    // Shows the frame of this moment and waits for the next. Out of sight it stops; seen again, it
    // is where it would have been, so faces that come back together stay out of step.
    const play = () => {
      clearTimeout(timer)
      if (!ready || document.hidden || !onScreen) return
      const now = performance.now()
      const was = index

      if (due <= now) due += Math.floor((now - due) / loop) * loop
      while (due <= now) {
        index = (index + 1) % frames.length
        due += frames[index].ms
      }
      if (index !== was) setShown({ cycle, index })
      timer = setTimeout(play, due - now)
    }

    // Out of step with its neighbours, so a list of faces does not blink in unison.
    const offset = 0.4 + ((started++ * 0.618034) % 1) * 0.6

    void Promise.all(frames.map(({ frame }) => preload(mexeriquinhaUrl(art, frame, size)))).then(
      () => {
        if (!live) return
        ready = true
        due = performance.now() + Math.round(frames[0].ms * offset)
        setShown({ cycle, index: 0 })
        play()
      },
    )
    document.addEventListener('visibilitychange', play)
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver((entries) => {
            onScreen = entries.at(-1)?.isIntersecting ?? true
            play()
          })

    if (image.current) observer?.observe(image.current)

    return () => {
      live = false
      clearTimeout(timer)
      observer?.disconnect()
      document.removeEventListener('visibilitychange', play)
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
      data-public-media=""
      ref={image}
      src={mexeriquinhaUrl(art, frame, size)}
      alt=""
      draggable={false}
      onPointerEnter={blinkOnHover ? onPointerEnter : undefined}
      className={className}
      style={mexeriquinhaFrameStyle(art, frame, style)}
    />
  )
}

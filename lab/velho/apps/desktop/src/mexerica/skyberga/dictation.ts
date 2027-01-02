// Push to talk on the voice Mexerica already has. The host hands over its dictation hook (the
// one the chat composer uses); this file only turns a hold of the microphone button into one
// take, and makes sure that take ends.
import { useCallback, useEffect, useRef } from 'react'

import type { HudVoice } from './HudComposer'

/** The part of the app's dictation a panel needs. `useVoiceDictation` already has this shape. */
export type SkybergaDictation = {
  /** False when no voice is set up in Settings › Voice. */
  available: boolean
  phase: { kind: 'idle' | 'recording' | 'transcribing' }
  /** Opens the microphone. It may take a while, or never open. */
  start: () => unknown
  /** Ends the take and turns it into text. Does nothing before the microphone opened. */
  stop: (options?: { send?: boolean }) => void
  /** Throws the take away, at any moment: opening, recording or being turned into text. */
  cancel: () => void
}

/** The host's dictation hook. The text of a kept take arrives in `onText`. */
export type UseSkybergaDictation = (options: {
  /** `pointing` marks what was said while pointing: it belongs to the question about it. */
  onText: (text: string, options: { send: boolean; pointing?: boolean }) => void
}) => SkybergaDictation

const UNAVAILABLE: SkybergaDictation = {
  available: false,
  phase: { kind: 'idle' },
  start: () => null,
  stop: () => null,
  cancel: () => null,
}

/** Stands in when the host gives no dictation: the microphone shows as off, with the reason. */
export const useNoDictation: UseSkybergaDictation = () => UNAVAILABLE

/**
 * The microphone button's side of a dictation. One hold is one take, and it ends exactly once:
 * kept if the person let go while it was recording, thrown away in every other case. A change
 * of `scene` (another session, generation or state) or the panel closing ends a hold that is
 * still open and discards it. A release that comes after that finds nothing left to end.
 */
export function useHudVoice(dictation: SkybergaDictation, scene: string): HudVoice {
  const latest = useRef(dictation)
  const holding = useRef(false)

  useEffect(() => {
    latest.current = dictation
  }, [dictation])

  const end = useCallback((keep: boolean) => {
    if (!holding.current) return
    holding.current = false
    const { phase, stop, cancel } = latest.current

    // A take that never started recording has nothing to keep, and `stop` would not end it:
    // cancelling is what makes a microphone that opens late close again.
    if (keep && phase.kind === 'recording') stop()
    else cancel()
  }, [])

  const start = useCallback(() => {
    const { available, start: open } = latest.current

    if (!available || holding.current) return
    holding.current = true
    try {
      // A take that fails to open is the host's to explain; the hold still ends on release.
      void Promise.resolve(open()).catch(() => null)
    } catch {
      holding.current = false
    }
  }, [])

  // What was being said belonged to the scene that was on screen.
  useEffect(() => () => end(false), [scene, end])

  return {
    available: dictation.available,
    recording: dictation.phase.kind === 'recording',
    onStart: start,
    onStop: end,
  }
}

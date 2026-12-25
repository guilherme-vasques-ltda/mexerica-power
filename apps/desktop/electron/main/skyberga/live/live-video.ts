// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { canSendLiveFrame, LIVE_FRAME_GATE } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { LiveAudioFacts, LiveSnapshot } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { maxFrameBytes } from './live-transport.ts'

/** Steps of one color channel a cell must move. Below it is compression or scaling noise. */
const CELL_STEP = 8
/** Cells that must move: fewer than a ticked checkbox takes, more than a blinking text cursor. */
const CHANGED_CELLS = 12

/**
 * Whether anything a person would notice changed. It counts the cells that moved, because an
 * average over the whole window hides a new button, an open menu or a typed line.
 */
export function liveFrameChanged(before: Uint8Array, after: Uint8Array): boolean {
  if (before.length !== after.length) return true
  let cells = 0

  for (let at = 0; at < before.length; at += 4) {
    if (
      Math.abs(before[at]! - after[at]!) >= CELL_STEP ||
      Math.abs(before[at + 1]! - after[at + 1]!) >= CELL_STEP ||
      Math.abs(before[at + 2]! - after[at + 2]!) >= CELL_STEP
    )
      cells++
    if (cells >= CHANGED_CELLS) return true
  }

  return false
}

export type MaskedFrame = { picture: Uint8Array; grid: Uint8Array }

export function createLiveVideo(
  snapshot: () => LiveSnapshot,
  admitted: () => LiveAudioFacts | null,
  capture: (signal: AbortSignal) => Promise<MaskedFrame | null>,
  send: (picture: Uint8Array) => boolean,
  sent: () => void,
  now = () => performance.now(),
) {
  let previous: Uint8Array | undefined
  let lastSentMs: number | null = null
  let pending = false
  /** Who waits for the screen as it is after something happened, not as it was before. */
  let waiting: (() => void)[] = []

  return {
    /** Settles once a picture taken from now on was sent or showed nothing new, or after `ms`. */
    settled(ms: number, signal: AbortSignal): Promise<void> {
      return new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer)
          signal.removeEventListener('abort', done)
          waiting = waiting.filter((waiter) => waiter !== done)
          resolve()
        }
        const timer = setTimeout(done, ms)

        waiting.push(done)
        signal.addEventListener('abort', done, { once: true })
        if (signal.aborted) done()
      })
    },
    clear() {
      previous?.fill(0)
      previous = undefined
    },
    async tick(signal: AbortSignal) {
      const current = admitted()

      if (
        pending ||
        signal.aborted ||
        !current ||
        !canSendLiveFrame(snapshot(), { ...current, changed: true, nowMs: now(), lastSentMs })
      )
        return
      pending = true
      const asked = [...waiting]
      let frame: MaskedFrame | null = null

      try {
        frame = await capture(signal)
        if (
          !frame ||
          signal.aborted ||
          frame.picture.length > maxFrameBytes ||
          frame.grid.length !== LIVE_FRAME_GATE.width * LIVE_FRAME_GATE.height * 4
        )
          return
        const fresh = admitted()
        const nowMs = now()
        const changed = !previous || liveFrameChanged(previous, frame.grid)
        let delivered = false

        if (
          fresh &&
          canSendLiveFrame(snapshot(), { ...fresh, changed, nowMs, lastSentMs }) &&
          send(frame.picture)
        ) {
          previous?.fill(0)
          previous = Uint8Array.from(frame.grid)
          lastSentMs = now()
          delivered = true
          sent()
        }
        // A refused picture leaves the model on the old screen: the step keeps waiting.
        if (delivered || !changed) for (const done of asked) done()
      } finally {
        pending = false
        frame?.grid.fill(0)
        frame?.picture.fill(0)
      }
    },
  }
}

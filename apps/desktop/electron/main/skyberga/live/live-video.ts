// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { canSendLiveFrame, LIVE_FRAME_GATE } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { LiveAudioFacts, LiveSnapshot } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { frameChanged } from '../../mexerica/skyberga/capture-adapter.ts'
import { maxFrameBytes } from './live-transport.ts'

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

  return {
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
        const changed = !previous || frameChanged(previous, frame.grid)

        if (
          fresh &&
          canSendLiveFrame(snapshot(), { ...fresh, changed, nowMs, lastSentMs }) &&
          send(frame.picture)
        ) {
          previous?.fill(0)
          previous = Uint8Array.from(frame.grid)
          lastSentMs = now()
          sent()
        }
      } finally {
        pending = false
        frame?.grid.fill(0)
        frame?.picture.fill(0)
      }
    },
  }
}

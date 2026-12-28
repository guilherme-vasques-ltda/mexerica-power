// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { promisify } from 'node:util'
import { gzip, gunzipSync } from 'node:zlib'

import { replayFrame } from '@/lib/agent/run-store/mirror'
import { frameType, RUN_STREAM_FRAME_MAX_BYTES } from '@/lib/agent/run-store/shared'

const MIN_BYTES = 16 * 1024
const MAX_BYTES = 4 * 1024 * 1024
const zip = promisify(gzip)

export type IdleReplay = ReturnType<typeof createIdleReplay>

export function createIdleReplay() {
  let frames: string[] = []
  let packed: Buffer | undefined
  let tooLittleSaved = false

  return {
    persisted: false,
    read(): string[] {
      if (packed) {
        frames = JSON.parse(gunzipSync(packed).toString('utf8')) as string[]
        packed = undefined
      }

      return frames
    },
    /**
     * Large tool inputs and results go, as in the Redis copy: the transcript-tail frame, kept
     * whole, replaces them in the client. Every frame keeps its place.
     */
    trim() {
      if (!this.persisted || packed) return
      for (const [index, frame] of frames.entries()) {
        if (frame.length <= RUN_STREAM_FRAME_MAX_BYTES) continue
        if (frameType(frame)?.startsWith('tool-')) frames[index] = replayFrame(frame)
      }
    },
    candidate() {
      if (packed || tooLittleSaved || !this.persisted) return false
      let chars = 0

      for (const frame of frames) {
        chars += frame.length
        if (chars > MAX_BYTES) return false
      }

      return chars >= MIN_BYTES
    },
    async prepare() {
      if (!this.candidate()) return
      const original = frames
      const raw = JSON.stringify(original)
      const size = Buffer.byteLength(raw)

      if (size > MAX_BYTES) {
        tooLittleSaved = true

        return
      }
      const zipped = await zip(raw, { level: 1 })

      if (zipped.length >= size * 0.75) {
        tooLittleSaved = true

        return
      }

      return () => {
        if (frames !== original) return
        const result = { items: original.length, estimatedBytes: size - zipped.length }

        packed = zipped
        frames = []

        return result
      }
    },
  }
}

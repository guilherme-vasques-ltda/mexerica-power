// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { promisify } from 'node:util'
import { gzip, gunzipSync } from 'node:zlib'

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

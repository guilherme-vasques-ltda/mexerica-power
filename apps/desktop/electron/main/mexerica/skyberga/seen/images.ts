// Cuts and shrinks the picture of a window. All of it stays in memory.
import { nativeImage } from 'electron'

import type { Bounds } from '../../../../../../../packages/skyberga/src/v1.2.ts'
import type { SeenAt } from './pictures.ts'
import type { SmallPicture } from './take-picture.ts'

/** The longest side the AI gets, and the most it may weigh. */
const LONGEST = 1400
const MOST_BYTES = 900_000
/** What the bar shows around the place, in points of the screen. */
const SHOWN = { width: 200, height: 80 }

export function shrinkPicture(bytes: Uint8Array): SmallPicture | null {
  const whole = nativeImage.createFromBuffer(Buffer.from(bytes))
  const { width, height } = whole.getSize()

  if (!width || !height) return null
  const scale = Math.min(1, LONGEST / Math.max(width, height))
  const small = whole.resize({ width: Math.round(width * scale), quality: 'best' })
  const data = small.toJPEG(80)

  return data.length > MOST_BYTES ? null : { data: data.toString('base64'), ...small.getSize() }
}

/** With the place in its middle, also at an edge, where the rest stays grey. */
function around(whole: Electron.NativeImage, area: Bounds, at: SeenAt, scale: number) {
  const width = Math.round(SHOWN.width * scale)
  const height = Math.round(SHOWN.height * scale)
  const size = whole.getSize()
  const left = Math.round((at.x - area.x) * scale - width / 2)
  const top = Math.round((at.y - area.y) * scale - height / 2)
  const x = Math.max(0, left)
  const y = Math.max(0, top)
  const piece = whole.crop({
    x,
    y,
    width: Math.min(size.width, left + width) - x,
    height: Math.min(size.height, top + height) - y,
  })
  const from = piece.toBitmap()
  const { width: wide, height: tall } = piece.getSize()
  const bitmap = Buffer.alloc(width * height * 4, 0x80)

  for (let row = 0; row < tall; row++)
    from.copy(
      bitmap,
      ((row + y - top) * width + x - left) * 4,
      row * wide * 4,
      (row + 1) * wide * 4,
    )
  for (let alpha = 3; alpha < bitmap.length; alpha += 4) bitmap[alpha] = 255

  return nativeImage.createFromBitmap(bitmap, { width, height })
}

/** `png`: this piece as it is, to compare. `shown`: what the bar shows around the place. */
export function cutPicture(bytes: Uint8Array, area: Bounds, piece: Bounds, at: SeenAt) {
  const whole = nativeImage.createFromBuffer(Buffer.from(bytes))
  const scale = whole.getSize().width / area.width

  if (!scale) return null
  const exact = whole.crop({
    x: Math.round((piece.x - area.x) * scale),
    y: Math.round((piece.y - area.y) * scale),
    width: Math.round(piece.width * scale),
    height: Math.round(piece.height * scale),
  })

  if (exact.isEmpty()) return null

  return {
    png: exact.toPNG().toString('base64'),
    shown: `data:image/jpeg;base64,${around(whole, area, at, scale).toJPEG(85).toString('base64')}`,
  }
}

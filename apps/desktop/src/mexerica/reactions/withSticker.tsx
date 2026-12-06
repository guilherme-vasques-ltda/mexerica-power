import { isStickerEmoji } from './sticker.ts'
import { StickerPartView } from './StickerPartView'

import type { StickerPart } from './sticker.ts'
import type { ReactNode } from 'react'

/** A part as the chat draws it: the sticker in its emoji's place, anything else by `render`. */
export function withSticker(
  parts: readonly ({ type: string; text?: string; data?: unknown } | StickerPart)[],
  index: number,
  render: () => ReactNode,
): ReactNode {
  const part = parts[index]

  if (isStickerEmoji(parts, index)) return null

  return part?.type === 'data-sticker' ? (
    <StickerPartView key={`sticker:${String(index)}`} part={part as StickerPart} />
  ) : (
    render()
  )
}

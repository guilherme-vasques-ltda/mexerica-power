import { textBeforeSticker } from './sticker.ts'
import { StickerPartView } from './StickerPartView'

import type { StickerPart } from './sticker.ts'
import type { ReactNode } from 'react'

type AnyPart = { type: string; text?: string; data?: unknown }

/**
 * A part as the chat draws it: the sticker as its art, the text before it without the emoji
 * the art stands in for, anything else as `render` draws it.
 */
export function withSticker<P extends AnyPart>(
  parts: readonly P[],
  index: number,
  render: (part: P) => ReactNode,
): ReactNode {
  const part = parts[index]
  const text = textBeforeSticker(parts, index)
  let node: ReactNode = null

  if (part.type === 'data-sticker')
    node = (
      <StickerPartView key={`sticker:${String(index)}`} part={part as unknown as StickerPart} />
    )
  else if (text === null) node = render(part)
  else if (text) node = render({ ...part, text })

  return node
}

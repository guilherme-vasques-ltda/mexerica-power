import { useState } from 'react'

import { STICKER_MOODS, stickerUrl } from './sticker.ts'

import type { StickerPart } from './sticker.ts'

/** The bot's sticker under its reply; its emoji if the image does not load. */
export function StickerPartView({ part }: { part: StickerPart }) {
  const [failed, setFailed] = useState(false)
  const emoji = STICKER_MOODS[part.data.mood]

  if (failed) return <p className="text-2xl">{emoji}</p>

  return (
    <img
      data-public-media=""
      src={stickerUrl(part)}
      alt={emoji}
      width={128}
      height={128}
      draggable={false}
      className="h-32 w-32 select-none object-contain"
      onError={() => setFailed(true)}
    />
  )
}

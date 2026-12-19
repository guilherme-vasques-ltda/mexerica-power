import { useEffect, useRef, useState } from 'react'

import type { LiveCaptionKind, SkybergaLiveFeed } from './live-bridge.ts'

type Scope = { sessionId: string; generation: number }
/** The last line of each kind, while Live is on the air in the stream they came from. */
export type LiveCaptions = Record<LiveCaptionKind, string | null>
type Kept = { place: string } & Partial<Record<LiveCaptionKind, string>>

export const NO_CAPTIONS: LiveCaptions = Object.freeze({ user: null, model: null, step: null })
/** Characters of a line the panel shows: the end of it, the part just said. */
export const CAPTION_VISIBLE = 90

const placeOf = (scope: Scope | null) =>
  scope ? `${scope.sessionId}/${String(scope.generation)}` : ''

/** The end of a long line, cut at a word where it can be, after an ellipsis. */
export function captionTail(text: string): string {
  const chars = Array.from(text)

  if (chars.length <= CAPTION_VISIBLE) return text
  const tail = chars.slice(-CAPTION_VISIBLE).join('')
  const space = tail.indexOf(' ')

  return `…${space > 0 && space < 24 ? tail.slice(space + 1) : tail}`
}

/**
 * The caption lines main pushes for the stream on screen. A line of another session or of an
 * old generation is dropped, and nothing is kept once Live is off the air.
 */
export function useLiveCaptions(
  feed: SkybergaLiveFeed | undefined,
  scope: Scope | null,
  onAir: boolean,
): LiveCaptions {
  const place = placeOf(onAir ? scope : null)
  const current = useRef(place)
  const [kept, setKept] = useState<Kept>({ place: '' })

  useEffect(() => {
    current.current = place
  }, [place])
  useEffect(() => {
    if (!feed) return

    return feed.onCaption((caption) => {
      const at = placeOf(caption)

      if (!at || at !== current.current) return
      setKept((last) => ({
        ...(last.place === at ? last : { place: at }),
        [caption.kind]: caption.text,
      }))
    })
  }, [feed])
  if (kept.place && kept.place !== place) setKept({ place: '' })
  if (!place || kept.place !== place) return NO_CAPTIONS

  return { user: kept.user ?? null, model: kept.model ?? null, step: kept.step ?? null }
}

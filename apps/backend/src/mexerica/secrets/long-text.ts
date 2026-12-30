// Long text is scanned in pieces, and other requests run between them. A piece starts and ends
// outside a token unless one very long word leaves no such place, and goes back over enough of the
// one before it to see whole a key that crosses the cut.
import { findSecrets } from '@/lib/secrets/scan'

const PIECE_CHARS = 512 * 1024
const OVERLAP_CHARS = 64 * 1024
const BREAK_SEARCH_CHARS = 4 * 1024

const breakFrom = (text: string, at: number) =>
  at + Math.max(0, text.slice(at, at + BREAK_SEARCH_CHARS).search(/[^\w.-]/))

export function* textPieces(text: string, size = PIECE_CHARS, overlap = OVERLAP_CHARS) {
  let from = 0
  let start = 0

  while (text.length - from > size) {
    const cut = breakFrom(text, from + size)

    yield text.slice(start, cut)
    from = cut
    start = Math.min(from, breakFrom(text, Math.max(0, from - overlap)))
  }
  yield text.slice(start)
}

export const pause = () => new Promise((resolve) => setImmediate(resolve))

/** Whether `text` holds a known key shape. */
export async function hasTokenShape(text: string): Promise<boolean> {
  for (const piece of textPieces(text)) {
    await pause()
    if ((await findSecrets(piece, 'tokenShapes')).length > 0) return true
  }

  return false
}

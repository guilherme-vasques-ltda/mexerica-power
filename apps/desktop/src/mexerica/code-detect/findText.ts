export const DETECTED_CODE_ATTR = 'data-detected-code'

const sources = new WeakMap<Element, string>()

/** Remembers the text as it was sent, for the find bar. */
export function keepSource(element: Element | null, source: string): void {
  if (element) sources.set(element, source)
}

/** A stretch of a text node, and where it starts in the searched text. */
export type Piece = { node: Text; from: number; length: number; start: number }

const isSpace = (char: string) => /\s/.test(char)

/**
 * Collects text nodes so that a search reads each message as it was sent. In detected code the
 * line breaks and spaces added for display are left out, and the ones taken out are put back.
 */
export function createTextCollector() {
  const pieces: Piece[] = []
  const chunks: string[] = []
  let size = 0
  let block: Element | null = null
  let source = ''
  let read = 0

  const append = (text: string) => {
    chunks.push(text)
    size += text.length
  }
  const addPiece = (node: Text, from: number, to: number) => {
    if (to <= from) return
    pieces.push({ node, from, length: to - from, start: size })
    append(node.data.slice(from, to))
  }

  return {
    pieces,
    text: () => chunks.join(''),
    add(node: Text) {
      const host = node.parentElement?.closest(`[${DETECTED_CODE_ATTR}]`) ?? null
      const kept = host ? sources.get(host) : undefined

      if (!host || kept === undefined) {
        block = null
        addPiece(node, 0, node.data.length)

        return
      }
      // The language name and the buttons are not part of the message.
      if (!node.parentElement?.closest('code')) return
      if (host !== block) {
        block = host
        source = kept
        read = 0
        // The line break Markdown leaves between blocks stands for the space that was there.
        const last = pieces.at(-1)

        if (last && last.start + last.length === size && !chunks.at(-1)?.trim()) {
          pieces.pop()
          size -= chunks.pop()?.length ?? 0
        }
        append(' ')
      }
      let from = 0

      for (let i = 0; i < node.data.length; i++) {
        const char = node.data[i]

        if (source[read] !== char && isSpace(char)) {
          addPiece(node, from, i)
          from = i + 1
          continue
        }
        const gap = read

        while (read < source.length && source[read] !== char && isSpace(source[read])) read++
        if (read > gap) {
          addPiece(node, from, i)
          from = i
          append(source.slice(gap, read))
        }
        read++
      }
      addPiece(node, from, node.data.length)
    },
  }
}

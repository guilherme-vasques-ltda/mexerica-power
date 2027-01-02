/** Small parts that make one readable pattern out of word lists and short expressions. */

/** Any of the words, separated by spaces; `_` is a space inside one and `*` any word ending. */
export const words = (list: string) => {
  const any = list.trim().split(/\s+/u).join('|')

  return `\\b(?:${any.replaceAll('_', '\\s').replaceAll('*', '\\w*')})\\b`
}

/** The parts in order, each at most the given number of characters after the one before. */
export const near = (first: string, ...rest: [number, string][]) =>
  new RegExp(first + rest.map(([gap, part]) => `.{0,${String(gap)}}${part}`).join(''), 'iu')

export const matcher =
  (...patterns: RegExp[]) =>
  (text: string) =>
    patterns.some((pattern) => pattern.test(text))

/** `text` in pieces of `size` characters that overlap: what a cut splits is whole in the next one. */
export function windows(text: string, size: number, overlap: number): string[] {
  const out: string[] = []

  for (let at = 0; at === 0 || at + overlap < text.length; at += size - overlap)
    out.push(text.slice(at, at + size))

  return out
}

/** The paragraphs and list items of a page, each with the lines it was wrapped over. */
export function paragraphs(text: string): string[] {
  const out: string[] = []
  let open = ''

  for (const line of text.split('\n')) {
    const starts = /^(?:[-*>|#]|\d{1,3}[.)]\s|```)/u.test(line.trimStart())

    if ((starts || !line.trim()) && open) {
      out.push(open)
      open = ''
    }
    if (line.trim()) open = open ? `${open} ${line.trim()}` : line.trim()
  }
  if (open) out.push(open)

  return out
}

// Where a comment on a deliverable points (MEP-1306): the quoted passage plus a little text before
// and after it, found again in the current text. Only letters and digits count, so spacing,
// punctuation and Markdown marks may change; the passage moving elsewhere keeps its comment.

export const ANCHOR_LIMITS = {
  /** Characters of the selection kept as the quote. */
  quote: 1_000,
  /** Characters kept before and after the quote, to tell repeated passages apart. */
  context: 32,
} as const

export const COMMENT_LIMITS = {
  /** Characters of a comment or a reply. */
  body: 4_000,
} as const

/** Past this many repeats of a quote, only the first ones are compared. */
const MAX_HITS = 1_000

export type CommentAnchor = { quote: string; prefix: string; suffix: string }
export type AnchorRange = { start: number; end: number }

const WORD = /[\p{L}\p{N}\p{M}]/u

/** A text folded once, to look up many anchors in it. */
export type FoldedText = { text: string; starts: number[]; ends: number[] }

/** Letters and digits only, lower case, each mapped back to where it sits in the original. */
export function foldText(text: string): FoldedText {
  let out = ''
  const starts: number[] = []
  const ends: number[] = []
  let at = 0

  for (const char of text) {
    const next = at + char.length

    if (WORD.test(char)) {
      const lower = char.toLowerCase()
      const kept = lower.length === char.length ? lower : char

      for (let unit = 0; unit < kept.length; unit += 1) {
        starts.push(at)
        ends.push(next)
      }
      out += kept
    }
    at = next
  }

  return { text: out, starts, ends }
}

/** Whether a selection has anything a comment can hold on to. */
export const isAnchorable = (quote: string): boolean => foldText(quote).text.length > 0

/** The anchor of the selection `[start, end)` of `text`. */
export function anchorAt(text: string, start: number, end: number): CommentAnchor {
  const quoteEnd = Math.min(end, start + ANCHOR_LIMITS.quote)

  return {
    quote: text.slice(start, quoteEnd),
    prefix: text.slice(Math.max(0, start - ANCHOR_LIMITS.context), start),
    suffix: text.slice(quoteEnd, quoteEnd + ANCHOR_LIMITS.context),
  }
}

function sharedEnd(a: string, b: string): number {
  let size = 0

  while (size < a.length && size < b.length && a[a.length - 1 - size] === b[b.length - 1 - size])
    size += 1

  return size
}

function sharedStart(a: string, b: string): number {
  let size = 0

  while (size < a.length && size < b.length && a[size] === b[size]) size += 1

  return size
}

/** Where the anchored passage is in `text` now; null when it is gone and the comment is loose. */
export const locate = (text: string, anchor: CommentAnchor): AnchorRange | null =>
  locateIn(foldText(text), anchor)

/** The same, in a text already folded: fold once, then look up every comment. */
export function locateIn(body: FoldedText, anchor: CommentAnchor): AnchorRange | null {
  const quote = foldText(anchor.quote).text

  if (!quote) return null
  const hits: number[] = []

  for (
    let at = body.text.indexOf(quote);
    at >= 0 && hits.length < MAX_HITS;
    at = body.text.indexOf(quote, at + 1)
  )
    hits.push(at)
  if (hits.length === 0) return null
  let best = hits[0] ?? 0

  if (hits.length > 1) {
    const prefix = foldText(anchor.prefix).text
    const suffix = foldText(anchor.suffix).text
    let score = -1

    for (const at of hits) {
      const after = at + quote.length
      const fit =
        sharedEnd(body.text.slice(Math.max(0, at - prefix.length), at), prefix) +
        sharedStart(body.text.slice(after, after + suffix.length), suffix)

      if (fit > score) {
        score = fit
        best = at
      }
    }
  }

  return { start: body.starts[best] ?? 0, end: body.ends[best + quote.length - 1] ?? 0 }
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function entity(whole: string, name: string): string {
  const code =
    name.startsWith('#x') || name.startsWith('#X')
      ? Number.parseInt(name.slice(2), 16)
      : name.startsWith('#')
        ? Number.parseInt(name.slice(1), 10)
        : Number.NaN

  if (Number.isNaN(code)) return ENTITIES[name.toLowerCase()] ?? whole

  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
}

/** Markdown as it reads once rendered: link targets, image addresses, autolinks, the numbers of
 *  ordered lists, the opening line of code fences and entities like `&amp;` as they show. */
export function markdownText(markdown: string): string {
  return markdown
    .replace(/^ {0,3}(?:`{3,}|~{3,})[^\n]*$/gmu, '')
    .replace(/^([ \t]*(?:>[ \t]*)*)\d{1,9}[.)](?=[ \t]|$)/gmu, '$1')
    .replace(/!\[([^\]\n]*)\]\([^)\n]*\)/gu, '$1')
    .replace(/\]\([^)\n]*\)/gu, ']')
    .replace(/<(?:https?|mailto):[^>\s]*>/giu, '')
    .replace(/^ {0,3}\[[^\]\n]+\]:[^\n]*$/gmu, '')
    .replace(/&(#\d{1,7}|#[xX][\da-fA-F]{1,6}|[a-zA-Z]{2,6});/gu, entity)
}

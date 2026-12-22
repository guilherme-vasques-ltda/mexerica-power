import { headingOf, markdownLines } from '../prompt-hygiene'

/**
 * One sentence ready for the rules: lower case, no accents or apostrophes, words one space
 * apart. `at[i]` is where its character `i` is in the original text.
 */
export type Sentence = {
  text: string
  at: number[]
  /** The heading it sits under, and the "…:" line its list hangs from, in the same form. */
  context: string[]
}

const LIST_ITEM = /^\s*(?:[-*+•]|\d{1,3}[.)])\s/u
const BLOCKQUOTE = /^ {0,3}>/u
// What a person quotes is an example, not an order. One quoted word is only emphasis.
const QUOTED = /"[^"\n]{1,400}"|“[^”\n]{1,400}”|«[^»\n]{1,400}»|`[^`\n]{1,400}`/gu
// The same in single quotes, which are also apostrophes: don't, customers', '24.
const SINGLE_QUOTED = /(?<![\p{L}\p{N}])['‘](?!\d)(?:[^'’\n]|['’](?=\p{L})){1,400}['’](?!\p{L})/gu
const DROPPED = /['’‘\p{M}]/u
const KEPT = /[\p{L}\p{N},:]/u

export const fold = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The text with quoted passages blanked, every other character in its place. */
const withoutQuotes = (text: string): string =>
  [QUOTED, SINGLE_QUOTED].reduce(
    (left, quoted) =>
      left.replace(quoted, (quote) => (/\s/u.test(quote) ? ' '.repeat(quote.length) : quote)),
    text,
  )

function plain(raw: string, offset: number): Pick<Sentence, 'text' | 'at'> {
  let text = ''
  const at: number[] = []
  let gap = false

  for (let index = 0; index < raw.length; index++) {
    const char = raw.charAt(index)

    if (DROPPED.test(char)) continue
    if (!KEPT.test(char)) {
      gap = text !== ''
      continue
    }
    if (gap && char !== ',' && char !== ':') {
      text += ' '
      at.push(offset + index)
    }
    gap = false
    for (const letter of fold(char)) {
      text += letter
      at.push(offset + index)
    }
  }

  return { text, at }
}

const SENTENCE_END = /[.!?;…](?=\s|$)/gu

/** The sentences of one paragraph or list item, each where it starts in the whole text. */
function split(block: string, offset: number): Pick<Sentence, 'text' | 'at'>[] {
  const sentences: Pick<Sentence, 'text' | 'at'>[] = []
  let from = 0

  for (const end of [...block.matchAll(SENTENCE_END), null]) {
    const to = end ? end.index : block.length
    const sentence = plain(block.slice(from, to), offset + from)

    if (sentence.text) sentences.push(sentence)
    from = end ? end.index + end[0].length : to
  }

  return sentences
}

/** The prose of the instructions, sentence by sentence, without code, blockquotes or examples. */
export function sentencesOf(source: string): Sentence[] {
  const sentences: Sentence[] = []
  let block: { text: string; start: number; listed: boolean; context: string[] } | null = null
  let heading = ''
  let lead = ''

  const flush = () => {
    if (!block) return
    const { context } = block

    for (const sentence of split(block.text, block.start)) sentences.push({ ...sentence, context })
    block = null
  }

  for (const line of markdownLines(withoutQuotes(source))) {
    const title = line.code ? null : headingOf(line.text)
    const listed = LIST_ITEM.test(line.text)

    if (line.code || title || BLOCKQUOTE.test(line.text) || !line.text.trim()) {
      flush()
      if (title) {
        heading = plain(title.title, 0).text
        lead = ''
      }
      continue
    }
    // A line that goes on in lower case is the same sentence, wrapped.
    if (block && !listed && /^\s*\p{Ll}/u.test(line.text)) block.text += `\n${line.text}`
    else {
      flush()
      block = {
        text: line.text,
        start: line.start,
        listed,
        context: [heading, listed ? lead : ''].filter(Boolean),
      }
    }
    if (!block.listed) lead = /:[\s*_]*$/u.test(block.text) ? plain(block.text, 0).text : ''
  }
  flush()

  return sentences
}

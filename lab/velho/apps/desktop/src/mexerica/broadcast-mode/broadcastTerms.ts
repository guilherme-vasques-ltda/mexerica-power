export const MAX_BROADCAST_TERMS = 100
export const MAX_BROADCAST_TERM_LENGTH = 120
export const MAX_BROADCAST_TERMS_DRAFT = 2 * MAX_BROADCAST_TERMS * (MAX_BROADCAST_TERM_LENGTH + 1)
const TERM_TOO_LONG = new RegExp(`.{${MAX_BROADCAST_TERM_LENGTH + 1}}`, 'u')

/** Trim spaces and discard empty or repeated lines. Reject oversized lists without losing saved terms. */
export function parseBroadcastTerms(draft: string): string[] | null {
  if (draft.length > MAX_BROADCAST_TERMS_DRAFT) return null
  const terms: string[] = []
  const seen = new Set<string>()

  for (const line of draft.split(/[\r\n\u2028\u2029]+/u)) {
    const term = line.trim()

    if (!term) continue
    if (TERM_TOO_LONG.test(term)) return null
    const folded = term.toLowerCase()

    if (seen.has(folded)) continue
    if (terms.length === MAX_BROADCAST_TERMS) return null
    seen.add(folded)
    terms.push(term)
  }

  return terms
}

const WORD_CHARACTER = String.raw`[\p{L}\p{M}\p{N}]`
// A line break, a no-break space or a soft hyphen still reads as the space of the name.
const SPACE = String.raw`[\s\u00AD\u200B]+`
const UNSEGMENTED_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u

/** Searches for literal terms. Short codes and numbers match on their own in space-separated scripts. */
export function compileBroadcastTerms(terms: readonly string[]): RegExp | null {
  if (terms.length === 0) return null
  const alternatives = terms
    .flatMap((term) => [...new Set([term, term.normalize('NFC'), term.normalize('NFD')])])
    .sort((a, b) => b.length - a.length)
    .map((term) => {
      // Escape only the regex syntax characters. Escaping punctuation such as '-' is invalid with /u.
      const literal = term.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll(/\s+/gu, SPACE)

      if (UNSEGMENTED_SCRIPT.test(term)) return literal
      if (/^.{1,3}$/u.test(term) || /^[\p{N}\s.,:/+-]+$/u.test(term)) {
        return `(?<!${WORD_CHARACTER})${literal}(?!${WORD_CHARACTER})`
      }

      return literal
    })

  return new RegExp(alternatives.join('|'), 'giu')
}

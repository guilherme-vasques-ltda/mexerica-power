// Mexerica: a short, deterministic signature of an error message, so the same
// failure seen in another folder, at another time or with other ids finds the
// Playbook that already solved it. No model involved.
import { createHash } from 'node:crypto'

const MAX_WORDS = 16

const PREFIX_NOISE: RegExp[] = [
  /\bhttps?:\/\/\S+/gu,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gu,
]
const WORD_NOISE: RegExp[] = [
  // Hashes: six or more hex characters with at least one digit. A run of hex
  // letters alone (abcdef, decade, facade) is kept as a word: real hashes almost
  // always hold a digit, and dropping such runs would erase ordinary words.
  /\b(?=[0-9a-f]*\d)[0-9a-f]{6,}\b/gu,
  /\d+/gu,
  /[^\p{L}\s]+/gu,
]

// Windows and Unix paths: any run of text with a slash in it.
const isPath = (word: string) => word.includes('/') || word.includes('\\')

export function computeErrorSig(text: string): string | null {
  let cleaned = text.toLowerCase()

  for (const pattern of PREFIX_NOISE) cleaned = cleaned.replace(pattern, ' ')
  cleaned = cleaned
    .split(/\s+/u)
    .filter((word) => !isPath(word))
    .join(' ')
  for (const pattern of WORD_NOISE) cleaned = cleaned.replace(pattern, ' ')
  const words = cleaned
    .split(/\s+/u)
    .filter((word) => word.length > 1)
    .slice(0, MAX_WORDS)

  if (words.length === 0) return null

  return createHash('sha256').update(words.join(' ')).digest('hex').slice(0, 16)
}

/** One signature per distinct source text, in order. */
export function errorSigsOf(texts: (string | undefined)[]): string[] {
  const sigs = texts.flatMap((text) => {
    const sig = text ? computeErrorSig(text) : null

    return sig ? [sig] : []
  })

  return [...new Set(sigs)]
}

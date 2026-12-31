// A kept answer is only for a plain preference. A question that reads like leave to approve, pay,
// buy, refund, send, publish, delete, grant access, sign in or handle a secret is never kept or
// used, whatever its category says. Deliberately broad: a false match only asks the person again.
// A word list cannot catch a request that avoids these words; see the tests for what it covers.
import { redactSecretsSync } from '@/lib/secrets/scan'

import { PARTS, WORDS } from './sensitive-words'

// Latin and Cyrillic accents only: marks of Indic, Thai and Japanese scripts carry meaning.
const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]|\p{Default_Ignorable_Code_Point}/gu, '')
    .normalize('NFC')
    .toLowerCase()

const START = '(?<![\\p{L}\\p{M}\\p{N}])'
const END = '(?![\\p{L}\\p{M}\\p{N}])'

const WORD_PATTERN = new RegExp(
  `${START}(?:${WORDS.map((word) => plain(word).replace(/\$$/u, END)).join('|')})`,
  'u',
)
const PART_PATTERN = new RegExp(PARTS.map((part) => plain(part)).join('|'), 'u')

/** Whether any of these texts makes the question one only the person answers, every time. */
export function sensitiveTexts(texts: readonly (string | undefined)[]): boolean {
  return texts.some((text) => {
    if (!text) return false
    const read = plain(text)

    return WORD_PATTERN.test(read) || PART_PATTERN.test(read) || redactSecretsSync(text) !== text
  })
}

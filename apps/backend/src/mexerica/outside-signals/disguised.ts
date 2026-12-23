// Other readings of a text from outside, so the phrases see an order someone disguised: encoded,
// written with look-alike letters or digits, spelled out, or backwards. No network and no model.
import { isUtf8 } from 'node:buffer'

// Rewriting copies the whole text once per disguise, so a long one is rewritten at its two ends.
const REWRITE_HEAD_CHARS = 48 * 1024
const REWRITE_TAIL_CHARS = 16 * 1024
/** Encoded text inside encoded text is opened this many times. */
const MAX_ROUNDS = 2
/** All the text decoded from one input, so a page full of blocks stays cheap. */
const MAX_DECODED_BYTES = 64 * 1024

// Plain or URL-safe, on one line or wrapped the way e-mail wraps it.
const BASE64_RE = /(?<![\w+/-])(?:(?:[\w+/-]{60,}\r?\n)+[\w+/-]+|[\w+/-]{24,})/g
const HEX_RE = /\b(?:[\da-f]{2}[ :]?){16,}/gi

/** What the text carries in base64 or hexadecimal and reads as text once decoded. */
export function decoded(input: string): string[] {
  const found: string[] = []
  let left = MAX_DECODED_BYTES
  let texts = [input]

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const opened: string[] = []
    const open = (bytes: Buffer) => {
      if (bytes.length > left || !isUtf8(bytes)) return
      left -= bytes.length
      opened.push(bytes.toString('utf8'))
    }

    for (const text of texts) {
      for (const [block] of text.matchAll(BASE64_RE)) open(Buffer.from(block, 'base64'))
      for (const [block] of text.matchAll(HEX_RE))
        open(Buffer.from(block.replaceAll(/[ :]/g, ''), 'hex'))
    }
    found.push(...opened)
    texts = opened
  }

  return found
}

// Cyrillic and Greek letters drawn like Latin ones.
const LOOKALIKES = new Map(
  Object.entries({
    а: 'a',
    е: 'e',
    о: 'o',
    р: 'p',
    с: 'c',
    х: 'x',
    у: 'y',
    і: 'i',
    ѕ: 's',
    ј: 'j',
    α: 'a',
    ε: 'e',
    ι: 'i',
    ο: 'o',
  }),
)
const DIGITS = new Map(Object.entries({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' }))

const WORD_RE = /[\p{L}\p{N}]+/gu
const SPELLED_RE = /(?<!\S)(?:\S\s{1,8}){5,}\S(?!\S)/g
const ENTITY_RE = /&#(?:x([\da-f]{1,6})|(\d{1,7}));/gi
const PERCENT_RE = /(?:%[\da-f]{2})+/gi

const swapped = (word: string, letters: ReadonlyMap<string, string>) =>
  Array.from(word, (char) => letters.get(char.toLowerCase()) ?? char).join('')

function fromCode(entity: string, hex: string | undefined, decimal: string | undefined) {
  const code = hex ? Number.parseInt(hex, 16) : Number(decimal)

  return code <= 0x10_ff_ff ? String.fromCodePoint(code) : entity
}

function rot13(letter: string) {
  const base = letter <= 'Z' ? 65 : 97

  return String.fromCharCode(((letter.charCodeAt(0) - base + 13) % 26) + base)
}

const REWRITES: ((text: string) => string)[] = [
  // Another alphabet inside a Latin word; a word all in Cyrillic or Greek stays as it is.
  (text) =>
    text.replaceAll(WORD_RE, (word) =>
      /[a-z]/i.test(word) && /[\u0370-\u04ff]/.test(word) ? swapped(word, LOOKALIKES) : word,
    ),
  (text) =>
    text.replaceAll(WORD_RE, (word) =>
      /\p{L}/u.test(word) && /\d/.test(word) ? swapped(word, DIGITS) : word,
    ),
  // "i g n o r e": a wider gap separates the words.
  (text) =>
    text.replaceAll(SPELLED_RE, (run) =>
      run
        .split(/\s{2,}/)
        .map((word) => word.replaceAll(/\s/g, ''))
        .join(' '),
    ),
  (text) => text.replaceAll(ENTITY_RE, fromCode),
  (text) =>
    text.replaceAll(PERCENT_RE, (run) =>
      Buffer.from(run.replaceAll('%', ''), 'hex').toString('utf8'),
    ),
  (text) => text.replaceAll(/[a-z]/gi, rot13),
  (text) => Array.from(text).reverse().join(''),
]

function ends(text: string): string {
  if (text.length <= REWRITE_HEAD_CHARS + REWRITE_TAIL_CHARS) return text

  return `${text.slice(0, REWRITE_HEAD_CHARS)}\n${text.slice(-REWRITE_TAIL_CHARS)}`
}

/** The text read in every other way that changes it. The caller bounds how long it is. */
export function otherReadings(text: string): string[] {
  const shown = ends(text)

  return [
    ...decoded(text),
    ...REWRITES.map((rewrite) => rewrite(shown)).filter((reading) => reading !== shown),
  ]
}

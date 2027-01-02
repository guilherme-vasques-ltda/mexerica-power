// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  AWS_SECRET_JOINT,
  AWS_SECRET_JOINT_SO_FAR,
  AWS_SECRET_NAMES,
} from '@/lib/secrets/aws-secret-names'

import { escapesAsSpace, percentAsSpace } from './escaped-text'
import { PROVIDER_STARTS } from './provider-shapes'

// How the key shapes in lib/secrets/nuphos-rule.ts begin.
const STARTS = [
  'AKIA',
  'ASIA',
  'IQoJb3JpZ2lu',
  'FQoGZXIvYXdz',
  'FwoGZXIvYXdz',
  'eyJ',
  'phs_',
  'phx_',
  'nus_',
  'nup_',
  'sbp_',
  'sb_secret_',
  'gho_',
  'ghp_',
  'ghr_',
  'ghs_',
  'ghu_',
  'xoxa-',
  'xoxb-',
  'xoxp-',
  'xoxr-',
  'xoxs-',
  'ibk_',
  'SG.',
  'sk-',
  'AIza',
  'Bearer',
  ...PROVIDER_STARTS,
]
// Invisible characters count: the scanner reads through them.
const KEY_CHARACTER = /[\w./+=~\-\p{Cf}\p{Default_Ignorable_Code_Point}]/u
// As in the scanner, a key may follow a name and an underscore.
const NOT_IN_WORD = '(?<![A-Za-z0-9])'
const KEY_START = new RegExp(
  String.raw`${NOT_IN_WORD}(?:${STARTS.join('|').replaceAll('.', '[.]')})`,
)
const LAST_WORD = /(?<!\w)\w[\w-]*$/
const AWS_VALUE = new RegExp(
  String.raw`(?:${NOT_IN_WORD}(?:${AWS_SECRET_NAMES.join('|')})(?:${AWS_SECRET_JOINT}[a-z0-9/+=]*|${AWS_SECRET_JOINT_SO_FAR})|secret_?access_?key\\?["']?\s*(?:=>|[=:])?\s*\\?["']?[a-z0-9/+=]*)$`,
  'i',
)
const BEARER_VALUE = /(?<![A-Za-z0-9])Bearer\s+[^\s"']*$/
// A Telegram bot token opens with a number, and nothing marks where that number begins.
const TELEGRAM_VALUE = /(?<!\d)\d{1,16}(?:(?::|%3a)(?:A[\w-]*)?|%3?)?$/i
// The same token once something else follows it: only a whole one still counts.
const TELEGRAM_WHOLE = /(?<!\d)\d{5,16}(?::|%3a)A[\w-]{34,}$/i
// A private key block, from its first line to its last. The line may still be arriving.
const BLOCK_OPENING = /^-----B(?:E|EG|EGI|EGIN(?: [A-Z0-9 ]{0,64}-{0,5})?)?$/
const BLOCK_FIRST = /^-----BEGIN [A-Z0-9 ]{0,64}PRIVATE KEY(?: BLOCK)?-----/
const BLOCK_LAST = /-----END [A-Z0-9 ]{0,64}PRIVATE KEY(?: BLOCK)?-----/
// So many short words in a row are a sentence about the block, not the key inside it.
const SENTENCE_WORDS = 8
const SHORT_WORD = 16
const NAME_REACH = 64
// Longer than any key. Without it, each chunk would scan again a run that never ends.
const MAX_HELD = 8_192
// A PGP block carries every subkey, and a photo.
const MAX_HELD_PGP = 40_000
// What a block may say before the key: `Version: ...`, `Comment: ...`. The last may still be arriving.
const BLOCK_HEADERS = /^(?:[\s>]*[A-Za-z][A-Za-z-]{0,32}:[^\n]*(?:\n|$))+/

/**
 * Where a key that may still be growing begins at the end of `raw`; raw.length when none. `next` is
 * the text already known to follow.
 */
export function pendingKeyStart(raw: string, next = ''): number {
  const text = escapesAsSpace(raw)
  const spaced = percentAsSpace(text)
  const start = pendingStart(text, next)

  if (spaced === text) return start
  // Read both ways, as the scanner does: the `%3A` of a Telegram token is part of it.
  const number = telegramNumber(text, next)

  return Math.min(
    start,
    pendingStart(spaced, next),
    // The number before that `%3A` may be the end of a key that only this reading sees.
    number && number.end < text.length
      ? pendingStart(spaced.slice(0, number.end), '', true)
      : text.length,
  )
}

/** The number at the end of `text` that may open a Telegram token, `next` telling whether it can. */
function telegramNumber(text: string, next: string, ended = false) {
  let run = text.length

  while (run > 0 && KEY_CHARACTER.test(text[run - 1] ?? ' ')) run--
  const from = Math.max(0, run - NAME_REACH)
  const found = ended
    ? TELEGRAM_WHOLE.exec(text.slice(from))
    : TELEGRAM_VALUE.exec(text.slice(from) + next.slice(0, 1))

  if (!found) return undefined
  const start = from + found.index

  return { start, end: start + (/^\d+/.exec(found[0])?.[0].length ?? 0) }
}

/** Where a private key block that has not closed yet begins; text.length when none. */
function openBlockStart(text: string): number {
  const at = text.lastIndexOf('-----B')

  if (at < 0) return text.length
  const block = text.slice(at)

  if (BLOCK_OPENING.test(block)) return at
  const first = BLOCK_FIRST.exec(block)?.[0]

  if (!first || BLOCK_LAST.test(block)) return text.length
  if (block.length > (first.includes(' BLOCK') ? MAX_HELD_PGP : MAX_HELD)) return text.length
  let short = 0

  // The last word may still be growing.
  const body = block.slice(first.length).replace(BLOCK_HEADERS, '')

  for (const word of body.trimStart().split(/\s+/).slice(0, -1)) {
    short = word.length < SHORT_WORD ? short + 1 : 0
    if (short === SENTENCE_WORDS) return text.length
  }

  return at
}

/** `ended` when `text` stops at a number known to be over, so only a key that ends there counts. */
function pendingStart(text: string, next = '', ended = false): number {
  let run = text.length

  while (run > 0 && KEY_CHARACTER.test(text[run - 1] ?? ' ')) run--
  const tail = text.slice(run)
  const starts = [text.length]
  const key = KEY_START.exec(tail)

  if (key) starts.push(run + key.index)
  const word = LAST_WORD.exec(tail.slice(-NAME_REACH))?.[0]

  // The whole word, and what follows each underscore in it.
  for (const { index } of word?.matchAll(/^|(?<=_)(?=[A-Za-z0-9])/g) ?? []) {
    const opening = word!.slice(index)

    if (
      STARTS.some((start) => start.startsWith(opening)) ||
      AWS_SECRET_NAMES.some((name) => name.startsWith(opening.toLowerCase()))
    )
      starts.push(text.length - opening.length)
  }
  const from = Math.max(0, run - NAME_REACH)

  for (const pattern of [AWS_VALUE, BEARER_VALUE]) {
    const value = pattern.exec(text.slice(from))

    if (value) starts.push(from + value.index)
  }
  const number = telegramNumber(text, next, ended)

  if (number) {
    starts.push(number.start)
    // The number may be the end of a key, which must not be cut in two.
    if (number.end < text.length) starts.push(pendingStart(text.slice(0, number.end), '', true))
  }

  return Math.min(
    openBlockStart(text),
    ...starts.filter((start) => text.length - start <= MAX_HELD),
  )
}

/** Whether `text` is at most how a key begins, such as `npm`, or a number: nothing secret yet. */
export const onlyOpensKey = (text: string) =>
  /^\d+$/.test(text) || STARTS.some((start) => start.startsWith(text))

/** The end of `text` to scan ahead of what follows it. A word it cuts in half cannot begin a key. */
export function wordContext(text: string): string {
  if (text.length <= NAME_REACH) return text

  return text.slice(-NAME_REACH).replace(/^\w+/, (word) => word.replace(/[^_]/g, 'x'))
}

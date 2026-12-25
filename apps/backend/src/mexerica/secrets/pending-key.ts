// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { escapesAsSpace, percentAsSpace } from './escaped-text'

const AWS_NAMES = ['aws_secret_access_key', 'secretaccesskey', 'aws_session_token', 'sessiontoken']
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
]
// Invisible characters count: the scanner reads through them.
const KEY_CHARACTER = /[\w./+=~\-\p{Cf}\p{Default_Ignorable_Code_Point}]/u
const KEY_START = new RegExp(String.raw`\b(?:${STARTS.join('|')})`)
const LAST_WORD = /(?<!\w)\w[\w-]*$/
const AWS_VALUE = new RegExp(
  String.raw`\b(?:${AWS_NAMES.join('|')})\\?["']?\s*[=:]?\s*\\?["']?[a-z0-9/+=]*$`,
  'i',
)
const BEARER_VALUE = /\bBearer\s+[^\s"']*$/
// A Telegram bot token opens with a number, and nothing marks where that number begins.
const TELEGRAM_VALUE = /(?<!\d)\d{1,16}(?:(?::|%3a)(?:A[\w-]*)?|%3?)?$/i
const NAME_REACH = 64
// Longer than any key. Without it, each chunk would scan again a run that never ends.
const MAX_HELD = 8_192

/**
 * Where a key that may still be growing begins at the end of `raw`; raw.length when none. `next` is
 * the text already known to follow.
 */
export function pendingKeyStart(raw: string, next = ''): number {
  const text = escapesAsSpace(raw)
  const spaced = percentAsSpace(text)
  const start = pendingStart(text, next)

  // Read both ways, as the scanner does: the `%3A` of a Telegram token is part of it.
  return spaced === text ? start : Math.min(start, pendingStart(spaced, next))
}

function pendingStart(text: string, next = ''): number {
  let run = text.length

  while (run > 0 && KEY_CHARACTER.test(text[run - 1] ?? ' ')) run--
  const tail = text.slice(run)
  const starts = [text.length]
  const key = KEY_START.exec(tail)

  if (key) starts.push(run + key.index)
  const word = LAST_WORD.exec(tail.slice(-NAME_REACH))?.[0]

  if (
    word &&
    (STARTS.some((start) => start.startsWith(word)) ||
      AWS_NAMES.some((name) => name.startsWith(word.toLowerCase())))
  )
    starts.push(text.length - word.length)
  const from = Math.max(0, run - NAME_REACH)

  for (const pattern of [AWS_VALUE, BEARER_VALUE]) {
    const value = pattern.exec(text.slice(from))

    if (value) starts.push(from + value.index)
  }
  // The character that follows tells whether the number can still open a token.
  const telegram = TELEGRAM_VALUE.exec(text.slice(from) + next.slice(0, 1))

  if (telegram) {
    const number = from + telegram.index
    const end = number + (/^\d+/.exec(telegram[0])?.[0].length ?? 0)

    starts.push(number)
    // The number may be the end of a key, which must not be cut in two.
    if (end < text.length) starts.push(pendingStart(text.slice(0, end)))
  }

  return Math.min(...starts.filter((start) => text.length - start <= MAX_HELD))
}

/** The end of `text` to scan ahead of what follows it. A word it cuts in half cannot begin a key. */
export function wordContext(text: string): string {
  if (text.length <= NAME_REACH) return text

  return text.slice(-NAME_REACH).replace(/^\w+/, (word) => '_'.repeat(word.length))
}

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
  'npm_',
  'github_pat_',
  'glpat-',
  'lin_api_',
  'sk_live_',
  'sk_test_',
  'rk_live_',
  'rk_test_',
  'shpat_',
  'shpca_',
  'shppa_',
  'shpss_',
  'hf_',
  'gsk_',
  'figd_',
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
// The same token once something else follows it: only a whole one still counts.
const TELEGRAM_WHOLE = /(?<!\d)\d{5,16}(?::|%3a)A[\w-]{34,}$/i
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

/** `ended` when `text` stops at a number known to be over, so only a key that ends there counts. */
function pendingStart(text: string, next = '', ended = false): number {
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
  const number = telegramNumber(text, next, ended)

  if (number) {
    starts.push(number.start)
    // The number may be the end of a key, which must not be cut in two.
    if (number.end < text.length) starts.push(pendingStart(text.slice(0, number.end), '', true))
  }

  return Math.min(...starts.filter((start) => text.length - start <= MAX_HELD))
}

/** Whether `text` is at most how a key begins, such as `npm`, or a number: nothing secret yet. */
export const onlyOpensKey = (text: string) =>
  /^\d+$/.test(text) || STARTS.some((start) => start.startsWith(text))

/** The end of `text` to scan ahead of what follows it. A word it cuts in half cannot begin a key. */
export function wordContext(text: string): string {
  if (text.length <= NAME_REACH) return text

  return text.slice(-NAME_REACH).replace(/^\w+/, (word) => '_'.repeat(word.length))
}

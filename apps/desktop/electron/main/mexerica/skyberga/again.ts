// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { InstantIntent } from './instant.ts'

const AGAIN = new Set([
  'de novo',
  'faz de novo',
  'outra vez',
  'mais uma vez',
  'again',
  'do it again',
  'once more',
  'one more time',
])
const REPEATS = new Set<InstantIntent['kind']>(['scroll', 'tab', 'zoom', 'history', 'volume'])

/** The last command once more. With none, it is an answer to whoever is in the conversation. */
export const asksAgain = (text: string) =>
  AGAIN.has(
    text
      .trim()
      .toLowerCase()
      .replace(/[.!]{1,3}$/u, ''),
  )

/** Doing one of these twice is what "again" asks for. */
export const repeats = (kind: InstantIntent['kind']) => REPEATS.has(kind)

/** There is nothing sure to repeat. */
export const NOT_REPEATED = {
  handled: true,
  ok: false,
  intent: 'control',
  error: 'quick_not_repeated',
} as const

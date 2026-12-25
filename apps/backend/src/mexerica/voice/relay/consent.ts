import policy from './approval-policy.json'
import { voiceNormalize } from './approval-policy'
import { SAID } from './words'

import type { Redacted } from './redact'
import type { Judged } from './router'

/**
 * What the person's words are while a card waits: a plain yes or a plain no, by the fixed short
 * phrases in approval-policy.json. A longer answer is judged by the call's router, which reads only
 * the person's words. And which words are held back from the Bot because they may be the call's own
 * voice heard again by the microphone: never because of who may be speaking.
 */

type Phrases = Record<string, string[]>

const ENDS = new Set(policy.ends)

/** The key of the call's language in the phrase lists. */
export function consentLanguage(tag: string): string {
  const lower = tag.toLowerCase()
  const base = lower.split('-')[0] ?? ''

  if (base === 'zh') return /-(tw|hk|mo|hant)\b/u.test(lower) ? 'zh-hant' : 'zh'

  return Object.hasOwn(policy.yes, base) ? base : 'en'
}

const settled = (text: string) => {
  let out = voiceNormalize(text).replaceAll('’', "'").trim()

  while (out && ENDS.has(out.at(-1) ?? '')) out = out.slice(0, -1)

  return out.trim()
}

function oneOf(phrases: Phrases, text: string, language: string): boolean {
  const said = settled(text)

  if (!said || /[?？¿]/u.test(said)) return false

  return (phrases[consentLanguage(language)] ?? []).some((phrase) => settled(phrase) === said)
}

/** A plain yes, nothing more, in the call's language. */
export const saidYes = (text: string, language: string) => oneOf(policy.yes, text, language)

/** A plain no, nothing more, in the call's language. */
export const saidNo = (text: string, language: string) => oneOf(policy.no, text, language)

/** The plain no of the call's language. */
export const plainNo = (language: string) =>
  (policy.no as Phrases)[consentLanguage(language)]?.[0] ?? 'no'

export function approvalAnswer(text: string, language: string): 'allow' | 'deny' | undefined {
  return saidYes(text, language) ? 'allow' : saidNo(text, language) ? 'deny' : undefined
}

/** A plain yes or no in any language the lists have: the person may answer in another than the call's. */
export const bareAnswer = (text: string) =>
  Object.keys(policy.yes)
    .map((language) => approvalAnswer(text, language))
    .find(Boolean)

/** A plain no, in the person's voice and not the call's own heard again. */
export const refuses = ({ text, echo }: { text: string; echo: boolean }) =>
  !echo && bareAnswer(text) === 'deny'

/** Requests held in a row before the voice asks the person to wait for it to stop talking. */
export const UNCLEAR_MAX = 2

/**
 * Holds back words that may be the call's own voice coming in through the microphone: the Bot's
 * answer, which may quote a page or a tool, must never become a request. The person talking over
 * the voice is taken as usual (TurnLedger tells them apart). The second time in a row the voice
 * asks to wait for it to stop, since asking again at once is itself talking over the answer.
 */
export function holder() {
  let unclear = 0

  return (utterance: { echo: boolean }): Redacted | undefined => {
    unclear = utterance.echo ? unclear + 1 : 0

    return utterance.echo ? (unclear >= UNCLEAR_MAX ? SAID.waitTurn : SAID.unclear) : undefined
  }
}

/** What the person's words are to what was just asked; their plain yes or no wins over `judged`. */
export function verdictOf(text: string, language: string, judged: Judged = 'unclear'): Judged {
  const plain = approvalAnswer(text, language) ?? bareAnswer(text)

  if (plain) return plain === 'allow' ? 'yes' : 'no'

  return /[?？¿]/u.test(text) ? 'unclear' : judged
}

import policy from './approval-policy.json'
import { voiceNormalize } from './approval-policy'
import { SAID } from './words'

import type { Redacted } from './redact'

/**
 * Whether what the person said is, on its own, a plain "yes" or a plain "no" in the call's
 * language. No model decides this: the whole utterance must be one of the fixed short phrases in
 * approval-policy.json. A question, a "but", a "maybe", a no or anything longer is not.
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

export function approvalAnswer(text: string, language: string): 'allow' | 'deny' | undefined {
  return saidYes(text, language) ? 'allow' : saidNo(text, language) ? 'deny' : undefined
}

/**
 * Why a request the person said stays out of the chat, as the fixed note for the voice model, or
 * nothing when it may go: words whose end is not proven where the provider gives word times, words
 * said over the operator's voice, and a bare yes or no while a card waits, which answers nothing
 * and must never reach the Bot as a message.
 */
export function heldBack(
  utterance: { text: string; endProven: boolean; overlapped: boolean },
  call: { wordTimes?: false },
  cardWaits: boolean,
): Redacted | undefined {
  if (!(utterance.endProven || call.wordTimes === false) || utterance.overlapped)
    return SAID.unclear
  // In any language the apps speak, not only the call's: the person may answer in another.
  const bare = Object.keys(policy.yes).some(
    (language) => saidYes(utterance.text, language) || saidNo(utterance.text, language),
  )

  return cardWaits && bare ? SAID.appOnly : undefined
}

/** Refusals in a row before the voice stops asking the person to say it again. */
export const UNCLEAR_MAX = 2

/**
 * `heldBack` for one call, counting the requests it refused as unclear in a row. Asking again is
 * itself the operator talking, so a person who answers at once may be refused again: from the
 * second in a row the voice says to type the request, and never asks again until one goes through.
 */
export function holder(call: { wordTimes?: false }) {
  let unclear = 0

  return (utterance: Parameters<typeof heldBack>[0], cardWaits: boolean) => {
    const held = heldBack(utterance, call, cardWaits)

    unclear = held === SAID.unclear ? unclear + 1 : 0

    return held === SAID.unclear && unclear >= UNCLEAR_MAX ? SAID.typeIt : held
  }
}

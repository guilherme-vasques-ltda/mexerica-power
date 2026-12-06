import policy from './approval-policy.json'
import { voiceNormalize } from './approval-policy'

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

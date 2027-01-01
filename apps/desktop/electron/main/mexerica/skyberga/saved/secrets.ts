// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What must never be kept. When in doubt it is a secret, and the request is not saved.
import { carriesCredential } from '../../../../../../../packages/redaction/src/credential-cues.ts'
import { redactText } from '../../../../../../../packages/redaction/src/redact.ts'
import { confirmReason } from '../confirm-policy.ts'
import { asciiDigits, isCard, isCnpj, isCpf, SECRET_WORDS } from '../receipt-number.ts'

import { fold } from './match.ts'
import { CUE_SCRIPTS, CUE_WORDS } from './secret-words.ts'

import type { SavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

const cues = `(?<![\\p{L}\\p{N}])(?:${fold(CUE_WORDS)})(?:s|es)?(?![\\p{L}\\p{N}])|${fold(CUE_SCRIPTS)}`
const cue = new RegExp(cues, 'u')
// "código 482913", "Passwort: x", "mot de passe : x".
const cueWithValue = new RegExp(`(?:${cues})\\s*(?:[:=]\\s*\\S|\\P{N}{0,10}?\\p{N}{3,})`, 'u')
const fieldWords = new RegExp(SECRET_WORDS.join('|'), 'iu')

/** The field is a secret whatever is typed in it. */
export function asksSecret(role: string, names: readonly string[]): boolean {
  return (
    role === 'AXSecureTextField' ||
    names.some(
      (name) =>
        cue.test(fold(name)) ||
        fieldWords.test(name) ||
        confirmReason({ role, label: name }) !== null,
    )
  )
}

const EMAIL = /(?<![\w.%+-])[\w.%+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){0,7}\.\p{L}{2,24}/gu
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const USERINFO = /\/\/[^\s/?#]*@/u
const LINK = /^(?:[a-z][a-z0-9+.-]*:\/\/|www\.)/i
const DOMAIN = /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(?:\/|$)/u
const DATE = /^\d{1,4}([./-])\d{1,2}\1\d{1,4}(?:T[\d:.+Z-]+)?$/u
const numberRun = /\p{Nd}(?:[ .\-/]?\p{Nd})*/gu

const isNumberSecret = (digits: string) => isCard(digits) || isCpf(digits) || isCnpj(digits)

/** A card, CPF or CNPJ, alone or beside other numbers. */
function holdsNumber(text: string) {
  return [...text.matchAll(numberRun)].some(([run]) => {
    const groups = run.split(/[ .\-/]/u).map(asciiDigits)

    return groups.some((group, from) => {
      let digits = ''

      // A group too long to be one number may still hold one.
      if (group.length > 19)
        for (let at = 0; at < group.length; at++)
          for (let length = 13; length <= 19; length++)
            if (isCard(group.slice(at, at + length))) return true
      for (let to = from; to < groups.length && digits.length <= 19; to++) {
        digits += groups[to]
        if (isNumberSecret(digits)) return true
      }

      return false
    })
  })
}

function looksRandom(token: string) {
  const long = token.match(/[A-Za-z0-9_+=-]{24,}/g)

  if (long?.some((run) => /[a-z]/i.test(run) && /\d/.test(run))) return true

  return (
    token.length >= 8 &&
    /\p{Ll}/u.test(token) &&
    /\p{Lu}/u.test(token) &&
    /\p{Nd}/u.test(token) &&
    /[^\p{L}\p{M}\p{N}]/u.test(token) &&
    !LINK.test(token) &&
    !DOMAIN.test(token) &&
    !DATE.test(token)
  )
}

const PHRASE_LENGTHS = new Set([12, 15, 18, 21, 24])

export function holdsSecret(text: string): boolean {
  const whole = text.normalize('NFKC').replace(/\p{Cf}/gu, '')

  if (USERINFO.test(whole)) return true
  // An e-mail address alone is ordinary.
  const rest = whole.replace(EMAIL, ' ')
  const folded = fold(rest)

  if (
    redactText(rest) !== rest ||
    carriesCredential(rest) ||
    cueWithValue.test(folded) ||
    UUID.test(rest) ||
    holdsNumber(rest)
  )
    return true
  const words = rest.trim().split(/[\s,;]+/u)

  if (PHRASE_LENGTHS.has(words.length) && words.every((word) => /^\p{Ll}+$/u.test(word)))
    return true
  const tokens = rest.trim().split(/\s+/u)
  // In a sentence the comma after a word is not part of it.
  const bare = (token: string) =>
    tokens.length > 1 ? token.replace(/(?<![.,;:)"'”])[.,;:)"'”]+$/u, '') : token

  return tokens.some((token) => looksRandom(bare(token)))
}

const LEADS_TO_CODE =
  /magic|invite|token|reset|verify|confirm|activat|log-?in|sign-?in|auth|session|share|recover|secret|passw|unsubscribe|join/i

const decoded = (part: string) => {
  try {
    return decodeURIComponent(part)
  } catch {
    return null
  }
}

/** Origin and path only, and the origin alone when the path may carry a code. Null: not kept. */
export function cleanUrl(url: string): string | null {
  let parsed: URL

  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) return null
  if (holdsSecret(parsed.hostname)) return null
  const parts = parsed.pathname.split('/').filter(Boolean)
  const coded = parts.some((part, at) => {
    const said = decoded(part)

    return (
      said === null ||
      /[=;]/.test(said) ||
      holdsSecret(said) ||
      (said.length >= 16 && /\p{L}/u.test(said) && /\p{N}/u.test(said) && !/\s/u.test(said)) ||
      (at < parts.length - 1 && LEADS_TO_CODE.test(said))
    )
  })

  return parsed.origin + (coded ? '/' : parsed.pathname)
}

function secretIn(step: SavedStep): boolean {
  if (step.action === 'open_url') return cleanUrl(step.url) !== step.url
  const texts = Object.entries(step).flatMap(([key, value]) =>
    key !== 'action' && typeof value === 'string' ? [value] : [],
  )

  if ('role' in step && step.role === 'AXSecureTextField') return true
  // A label the Bot only saw covered cannot be found again, and what it covered was personal.
  if (texts.some((text) => /\[redacted\]|\[•••\]/.test(text) || holdsSecret(text))) return true
  if (step.action !== 'type') return false
  if (step.label) return asksSecret(step.role, [step.label])

  return /^\p{Nd}{3,8}$/u.test(step.text.replace(/[\s-]/gu, ''))
}

/** One character of a code at a time: a key, a button of a keypad or a box of its own. */
function oneCharacter(step: SavedStep): boolean {
  if (step.action === 'keys') {
    const parts = step.keys.split('+')

    return parts.pop()!.length === 1 && parts.every((part) => part === 'shift')
  }
  if (step.action === 'type') return /^\p{Nd}$/u.test(step.text.trim())

  return (
    'label' in step && step.action !== 'scroll' && /^\p{Nd}(?:\s+\p{L}{2,5})?$/u.test(step.label)
  )
}

export const hasSecret = (steps: readonly SavedStep[]) =>
  steps.some(secretIn) || steps.filter(oneCharacter).length >= 3

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable sonarjs/super-linear-regex -- Every text and address of a step is at most 2048 characters. */
// What never goes into a saved request: a password, a code, a card, a document, a key. When in
// doubt it is a secret, and the request is not saved.
import { redactText } from '../../../../../../../packages/redaction/src/redact.ts'

import { asciiDigits, isCard, isCnpj, isCpf } from '../receipt-number.ts'
import { fold } from './fold.ts'
import { PLACE_CODE, SECRET_WORD } from './secret-words.ts'
import { namesDigit, tellsSecret, withoutNumbers } from './told-secret.ts'

import type { SavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u
const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/iu
/** `AB12-CD34-EF56`: how recovery codes and licences are written. */
const GROUPS =
  /(?<![\p{L}\p{N}-])(?=[a-z0-9-]*\d)(?=[a-z0-9-]*[a-z])[a-z0-9]{3,8}(?:-[a-z0-9]{3,8}){1,11}(?![\p{L}\p{N}-])/iu
const DIGIT_RUN = /\p{Nd}+(?:[ ./-]\p{Nd}+)*/gu
const WEB = /(?:https?:\/\/|(?<![@\p{L}\p{N}.-])(?:[a-z0-9-]+\.)+[a-z]{2,}\/)[^\s"'<>]+/giu
const PHRASE_LENGTHS = new Set([12, 15, 18, 21, 24])

/** The name of a field or of what was said about a value, such as "contraseña:". */
export function namesSecret(label: string): boolean {
  const said = fold(label)
    .replace(/[_*:：]+/gu, ' ')
    .replace(PLACE_CODE, ' ')

  return SECRET_WORD.test(said)
}

/** One unbroken run of characters that no person writes as a word. */
function looksMade(word: string): boolean {
  const bare = word.replace(/^[("'“«]+|[)"'”»,;:.!?]+$/gu, '')

  if (bare.length < 6 || EMAIL.test(bare) || /^https?:/iu.test(bare)) return false
  const letters = /\p{L}/u.test(bare)
  const digits = /\p{Nd}/u.test(bare)

  if (letters && digits && /[^\p{L}\p{M}\p{N}\s.,:/'’%ºª°()+-]/u.test(bare)) return true
  // "iPhone15" and "Q3-2026" stay; a long mix of both does not.
  if (letters && digits && /^[\w=+/-]{10,}$/u.test(bare) && (bare.match(/\d/gu)?.length ?? 0) > 2)
    return !/^\p{L}+[-_ ]?\d{1,4}$/u.test(bare)

  return /^[\w=+/-]{24,}$/u.test(bare) && !/^[\p{Ll}-]+$/u.test(bare)
}

/** The words that give a wallet or an account back are written in a row, with no comma or stop. */
function isRecoveryPhrase(text: string) {
  const words = withoutNumbers(text)
    .trim()
    .split(/[\s,]+/u)

  return PHRASE_LENGTHS.has(words.length) && words.every((word) => /^[a-z]{3,8}$/iu.test(word))
}

const isPersonalNumber = (found: string) => {
  const digits = asciiDigits(found)

  // Two dates in a row are not a card.
  return (isCard(digits) && !found.includes('/')) || isCpf(digits) || isCnpj(digits)
}

/** A card or a document among other numbers, such as the date written after it. */
function holdsPersonalNumber(run: string) {
  if (isPersonalNumber(run)) return true
  const groups = run.match(/\p{Nd}+[ ./-]?/gu) ?? []

  // The longest way to write one has five groups: 11.222.333/0001-81.
  return groups.some((first, from) =>
    [1, 2, 3, 4, 5].some((size) => {
      const found = groups
        .slice(from, from + size)
        .join('')
        .replace(/[ ./-]$/u, '')
      const digits = asciiDigits(found)
      const written = size === 1 || asciiDigits(first).length === 4

      return (written && !found.includes('/') && isCard(digits)) || isCpf(digits) || isCnpj(digits)
    }),
  )
}

/** An address in the middle of a text, held to the same rule as one of its own. */
function holdsSecretAddress(text: string) {
  return (text.match(WEB) ?? []).some((found) => {
    const said = found.replace(/[).,;:!?]+$/u, '')
    const url = /^https?:/iu.test(said) ? said : `https://${said}`
    const clean = cleanUrl(url)

    return !clean || clean.replace(/\/$/u, '') !== url.replace(/\/$/u, '')
  })
}

/** A text that says it has a secret: "contraseña: azul", or the words that give a wallet back. */
export const saysSecret = (text: string) =>
  tellsSecret(text) ||
  isRecoveryPhrase(text) ||
  (namesSecret(text) && /\p{Nd}{3,}|[:=：]\s*\S/u.test(text))

/** A secret in the text itself, wherever it was written. */
export function holdsSecret(raw: string): boolean {
  const text = raw.normalize('NFKC').replace(/\p{Cf}/gu, '')
  const bare = text.trim()

  if (/^\p{Nd}{6}$/u.test(bare) || /^\p{Nd}{3}[ -]\p{Nd}{3}$/u.test(bare)) return true
  if (saysSecret(text)) return true
  if (UUID.test(text) || GROUPS.test(text)) return true
  if ([...text.matchAll(DIGIT_RUN)].some(([found]) => holdsPersonalNumber(found))) return true
  if (holdsSecretAddress(text)) return true
  // An e-mail address is the one thing that rule hides and a request may keep.
  const known = text.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/gu, 'x')

  if (redactText(known) !== known && !/[/\\](?:Users|home)[/\\]/iu.test(known)) return true

  return text.split(/\s+/u).some(looksMade)
}

const SEGMENT_CODE = (part: string) =>
  holdsSecret(part) ||
  /^\p{Nd}{5,}$/u.test(part) ||
  (part.length >= 8 &&
    /\d/u.test(part) &&
    /[a-z]/iu.test(part) &&
    !/^\p{L}+(?:-\p{L}+)*-\d{1,4}$/u.test(part)) ||
  (part.length >= 20 && !part.includes('-') && !part.includes('_')) ||
  (/[a-z]/u.test(part.slice(1)) && /[A-Z]/u.test(part.slice(1)) && part.length >= 16)

/** The site and the path. Only the site when a part of the path may be a code. */
export function cleanUrl(raw: string): string | null {
  try {
    const { protocol, origin, pathname, hostname, username, password } = new URL(raw)

    if (!/^https?:$/u.test(protocol) || username || password || hostname.split('.').some(looksMade))
      return null
    const parts = decodeURIComponent(pathname).split('/').filter(Boolean)
    const code =
      parts.some(SEGMENT_CODE) ||
      parts.some((part) => /^(?:magic|token|verify|reset|invite|otp|confirm|activate)/iu.test(part))

    return code ? `${origin}/` : origin + pathname
  } catch {
    return null
  }
}

/** Words a step carries, apart from its address, which `cleanUrl` answers for. */
function wordsOf(step: SavedStep): string[] {
  switch (step.action) {
    case 'open_app':
      return [step.app]
    case 'menu':
      return [step.menu]
    case 'send':
      return [step.to ?? '', 'label' in step ? step.label : '']
    case 'type':
      return [step.label ?? '', step.text]
    case 'click':
    case 'double_click':
    case 'right_click':
    case 'scroll':
      return [step.label]
    case 'open_url':
    case 'keys':
    case 'window_scroll':
    case 'volume':
    case 'yours':
      return []
  }
}

export function stepHoldsSecret(step: SavedStep): boolean {
  if (step.action === 'open_url') return cleanUrl(step.url) !== step.url
  if (wordsOf(step).some(holdsSecret)) return true
  if (step.action !== 'type') return false
  if (step.role === 'AXSecureTextField' || namesSecret(step.label ?? '')) return true

  return !step.label && /^\p{Nd}{3,8}$/u.test(step.text.normalize('NFKC').trim())
}

/** "2", "2 ABC", "1 ou 7" and a letter alone: the keys of a keyboard drawn on the screen. */
const keyLike = (label: string) =>
  namesDigit(label) ||
  /^(?:\S|\p{Nd}[\s/,-].{0,12}|\p{Nd}\D{0,4})$/u.test(label.normalize('NFKC').trim())

/** One by one they say nothing. In a row they are a password or a code. */
export function spellsSecret(steps: readonly SavedStep[]): boolean {
  const keys = steps.filter(
    (step) =>
      ((step.action === 'click' || step.action === 'double_click') && keyLike(step.label)) ||
      (step.action === 'type' && keyLike(step.text)) ||
      (step.action === 'keys' && /^(?:shift\+)?[a-z0-9]$/u.test(step.keys)),
  )

  return keys.length >= 3
}

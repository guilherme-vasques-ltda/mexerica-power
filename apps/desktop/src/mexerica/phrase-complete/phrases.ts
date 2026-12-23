// Phrases the person has already sent, to finish the one being typed (MEP-1772). Rules only:
// nothing here reads the screen, calls an AI or leaves the computer.
import { detectSecret } from '../paste-secret/detectSecret.ts'

export type Phrase = { text: string; uses: number; at: number }
/** `once`: marks of what was sent a single time, never its text. */
export type Phrases = { known: Phrase[]; once: number[] }

export const NO_PHRASES: Phrases = { known: [], once: [] }
export const MAX_PHRASES = 200
const MIN_CHARS = 8
const MAX_CHARS = 120
const MIN_TYPED = 3

/** Small letters and no accents, one per letter shown, so a prefix of it is a prefix of the text. */
const letters = (text: string) =>
  Array.from(text.normalize('NFC'), (letter) => ({
    letter,
    fold: letter
      .normalize('NFD')
      .replace(/[\u0300-\u036F]/gu, '')
      .toLowerCase(),
  }))

const fold = (text: string) =>
  letters(text)
    .map((one) => one.fold)
    .join('')

/** Too short to give the phrase back: many texts share one mark. */
function mark(text: string): number {
  let hash = 0x811c9dc5

  for (const letter of fold(text)) hash = Math.imul(hash ^ letter.codePointAt(0)!, 0x01000193)

  return hash >>> 0
}

/** Words that come with a password or a code, in the languages of the app. */
const ABOUT_SECRETS = [
  ['senha', 'password', 'passcode', 'passwort', 'kennwort', 'contrasena', 'clave', 'mot de passe'],
  ['parola d', 'hasło', 'парол', 'sandi', 'secret', 'segredo', 'token', 'api key', 'chave'],
  ['pin ', ' pin', 'codigo', 'code d', 'verification', 'otp', '2fa', 'cvv', 'パスワード', '暗証'],
  [
    '비밀번호',
    '암호',
    '密码',
    '密碼',
    '口令',
    'รหัส',
    'पासवर्ड',
    'পাসওয়ার্ড',
    'پاس ورڈ',
    "ñe'ẽñemi",
  ],
]
  .flat()
  .map(fold)

/** Languages written without spaces: there, a phrase may be a single run of letters. */
const NO_SPACES = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}]/u
const PLAIN =
  /^(?:[\p{L}\p{M}\p{N}\p{Zs}\p{Extended_Pictographic}'’"“”«».,;:!?¿¡…()\-–—、。，！？：；؟،۔।%]|\u200C|\u200D|\uFE0F)+$/u

/** The phrase as kept, or null when it must not be learned. */
export function learnable(text: string): string | null {
  const phrase = text.trim()
  const size = Array.from(phrase).length

  if (size < MIN_CHARS || size > MAX_CHARS || /[\n\r]/u.test(phrase)) return null
  // Links, e-mails, mentions, commands and paths all carry a sign that is not here.
  if (!PLAIN.test(phrase) || /\p{L}[.:]\p{L}/u.test(phrase)) return null
  // A lone word may be a password; a word with digits in it, a code.
  if (!/\p{L}\p{Zs}+\S/u.test(phrase) && !NO_SPACES.test(phrase)) return null
  if ((phrase.match(/\p{N}/gu)?.length ?? 0) >= 4) return null
  if (/\p{L}\p{N}|\p{N}\p{L}/u.test(phrase) && !NO_SPACES.test(phrase)) return null
  if (/\p{Ll}\p{Lu}/u.test(phrase)) return null
  const folded = fold(phrase)

  if (ABOUT_SECRETS.some((word) => folded.includes(word)) || detectSecret(phrase)) return null

  return phrase
}

const older = (a: Phrase, b: Phrase) => a.uses - b.uses || a.at - b.at

/** What is known after sending `text`; it enters the second time it is sent. */
export function learn(phrases: Phrases, text: string, now: number): Phrases {
  const phrase = learnable(text)

  if (!phrase) return phrases
  const id = fold(phrase)
  const kept = phrases.known.find((one) => fold(one.text) === id)
  const others = phrases.known.filter((one) => one !== kept)

  if (kept)
    return { ...phrases, known: [...others, { text: phrase, uses: kept.uses + 1, at: now }] }
  const seen = mark(phrase)

  if (!phrases.once.includes(seen))
    return { ...phrases, once: [...phrases.once, seen].slice(-MAX_PHRASES) }
  const room = others.length < MAX_PHRASES ? others : others.toSorted(older).slice(1 - MAX_PHRASES)

  return {
    known: [...room, { text: phrase, uses: 2, at: now }],
    once: phrases.once.filter((one) => one !== seen),
  }
}

export function forget(phrases: Phrases, text: string): Phrases {
  return { ...phrases, known: phrases.known.filter((one) => one.text !== text) }
}

/** The rest of the phrase used most that begins with all of `typed`, or an empty text. */
export function completion(phrases: readonly Phrase[], typed: string): string {
  if (typed.length > MAX_CHARS * 2 || /[\n\r]/u.test(typed)) return ''
  // The editor may write a space as a no-break one.
  const start = letters(typed.replaceAll('\u00A0', ' '))

  if (start.length < MIN_TYPED || start.length > MAX_CHARS) return ''
  let best: Phrase | undefined
  let rest = ''

  for (const phrase of phrases) {
    if (best && older(phrase, best) <= 0) continue
    const whole = letters(phrase.text)

    if (whole.length <= start.length || start.some((one, i) => one.fold !== whole[i]!.fold))
      continue
    best = phrase
    rest = whole
      .slice(start.length)
      .map((one) => one.letter)
      .join('')
  }

  return rest
}

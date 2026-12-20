// Multilingual vocative phrases and address suffixes for all 21 Mexerica product locales
// (ordered longest-first within each list).

/** Space-delimited vocative greetings / attention getters across all spaced-script locales. */
export const SPACED_VOCATIVE_PREFIXES = [
  's il vous plait',
  's il te plait',
  'entschuldigung',
  'excusez moi',
  'com licenca',
  'mba eichapa',
  'przepraszam',
  'ascoltami',
  'excuse moi',
  'excuse me',
  'por favor',
  'disculpa',
  'disculpe',
  'извините',
  'вибачте',
  'escucha',
  'bonjour',
  'bonsoir',
  'permisi',
  'scusami',
  'scusate',
  '실례합니다',
  '안녕하세요',
  'السلام علیکم',
  'السلام عليكم',
  'привет',
  'привіт',
  'coucou',
  'pardon',
  'perdon',
  'escuta',
  'tolong',
  'please',
  'salut',
  'hello',
  'hallo',
  'salve',
  'czesc',
  'नमस्ते',
  'হ্যালো',
  '저기요',
  '이봐요',
  'hola',
  'halo',
  'fala',
  'oiga',
  'okay',
  'maaf',
  'ciao',
  'senti',
  'ej',
  '저기',
  '안녕',
  '이봐',
  '헤이',
  'hey',
  'ola',
  'alo',
  'oye',
  'che',
  'dis',
  'hai',
  'hei',
  'ei',
  'oi',
  'hi',
  'ok',
  'yo',
  'ey',
  'eh',
  'he',
  '야',
] as const

/** No-space script vocative prefixes across zh-CN, zh-TW, ja, and th (may touch the bot name directly). */
export const NOSPACE_VOCATIVE_PREFIXES = [
  'ขอโทษครับ',
  'ขอโทษค่ะ',
  'ขอโทษนะ',
  'สวัสดีครับ',
  'สวัสดีค่ะ',
  'すみません',
  'すいません',
  'こんにちは',
  'もしもし',
  '打扰一下',
  '打擾一下',
  'สวัสดี',
  'ขอโทษ',
  '请问',
  '請問',
  '麻烦',
  '麻煩',
  '哈喽',
  '哈囉',
  '你好',
  '您好',
  'ねえ',
  'ねぇ',
  'おい',
  'เฮ้',
  'เห้ย',
  'ช่วย',
  'นี่',
  'คุณ',
  '嗨',
  '嘿',
  '喂',
] as const

/** Honorific / vocative / polite suffixes attached directly to a name in ja, ko, and th. */
export const ADDRESS_SUFFIXES = [
  'นะครับ',
  'นะคะ',
  'ครับ',
  'ค่ะ',
  'คะ',
  'นะ',
  'さん',
  'くん',
  'ちゃん',
  'さま',
  '様',
  '님',
  '씨',
  '야',
  '아',
] as const

export const NOSPACE_SCRIPT_CHAR =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u
export const WORD_CHAR = /[\p{L}\p{N}]/u
const LEADING_SEP_CHAR = /[\s,،、，!！:：;；—–-]/u
const TRAILING_PUNCT_CHAR = /[.,،!?؟۔。！？…~、，:;'"」』)）\s]/u

/** Normalizes text across all 21 Mexerica locales (NFKC fullwidth, strip Latin diacritics, NFC Hangul/Kana). */
export function normalizeWakeText(text: string): string {
  return text
    .normalize('NFKC')
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replaceAll(/\s+/g, ' ')
    .trim()
}

export function trimLeadingSep(input: string): string {
  let start = 0

  while (start < input.length && LEADING_SEP_CHAR.test(input[start]!)) start++

  return input.slice(start)
}

export function trimTrailingPunct(input: string): string {
  let end = input.length

  while (end > 0 && TRAILING_PUNCT_CHAR.test(input[end - 1]!)) end--

  return input.slice(0, end)
}

export function readLeadingToken(input: string): string {
  let end = 0

  while (end < input.length && WORD_CHAR.test(input[end]!)) end++

  return input.slice(0, end)
}

export function readTrailingToken(input: string): string {
  let start = input.length

  while (start > 0 && WORD_CHAR.test(input[start - 1]!)) start--

  return input.slice(start)
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > 2) return 3
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)

  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!

    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const saved = prev[j]!
      const cost = a[i - 1] === b[j - 1] ? 0 : 1

      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + cost)
      diag = saved
    }
  }

  return prev[b.length]!
}

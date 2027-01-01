// A kept answer is only for a plain preference. A question that reads like leave to approve, pay,
// buy, refund, send, publish, delete, grant access, sign in or handle a secret is never kept or
// used, whatever its category says. Deliberately broad: a false match only asks the person again.
// A word list cannot catch a request that avoids these words; see the tests for what it covers.
import { redactSecretsSync } from '@/lib/secrets/scan'

import { PARTS, WORDS } from './sensitive-words'
import { YES_NO_WORDS } from './yes-no-words'

// Latin and Cyrillic accents only: marks of Indic, Thai and Japanese scripts carry meaning.
const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]|\p{Default_Ignorable_Code_Point}/gu, '')
    .normalize('NFC')
    .toLowerCase()

const START = '(?<![\\p{L}\\p{M}\\p{N}])'
const END = '(?![\\p{L}\\p{M}\\p{N}])'

const WORD_PATTERN = new RegExp(
  `${START}(?:${WORDS.map((word) => plain(word).replace(/\$$/u, END)).join('|')})`,
  'u',
)
const PART_PATTERN = new RegExp(PARTS.map((part) => plain(part)).join('|'), 'u')

// A digit, or a Chinese numeral, beside a currency sign, code or name.
const AMOUNT =
  "[\\p{Nd}零一二三四五六七八九十百千万萬億两兩][\\p{Nd}.,' 零一二三四五六七八九十百千万萬億两兩]*(?:(?:k|mil|thousand|million|milhao|milhoes|lakh|crore|ribu|juta|тыс|тис|млн|만|억|천)\\.?)?"
const CURRENCY = plain(
  '(?:[$€£¥₩₹৳฿₲₽₴₫₱]|(?<![a-z])(?:rs|rp|zł|brl|usd|eur|gbp|jpy|cny|krw|thb|idr|ars|inr|bdt|pkr|pyg|rub|pln|uah|twd|chf|cad|aud|mxn|reais|real|dolares|dollars?|euros?|pesos?|libras?|pounds?|yen|yuan|won|baht|rupiah|rupees?|rupias?|guaranies|guaranis?|francos?|francs?|franken|zlot[a-ząęłóśźż]*|złot[a-ząęłóśźż]*|centavos?|cents?)(?![a-z])|元|圆|圓|块|塊|円|원|บาท|रुपय|रुपए|टका|টাকা|روپ|грн|гривн|гривень|руб|долар|доллар|евро|євро)',
)
const MONEY_PATTERN = new RegExp(`${CURRENCY}\\s?${AMOUNT}|${AMOUNT}\\s?${CURRENCY}`, 'u')

const YES_NO = new Set(YES_NO_WORDS.map((word) => plain(word)))
const LEADING = /^([\p{L}\p{M}]+)\s*(?:[,.!;:—–-]|$)/u

/** A yes, a no, an ok or a cancel, alone or heading the rest after a mark. */
function yesOrNo(value: string): boolean {
  const read = plain(value).trim()
  const words = read.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)
  const head = LEADING.exec(read)?.[1]

  return (
    (words.length > 0 && words.every((word) => YES_NO.has(word))) ||
    Boolean(head && YES_NO.has(head))
  )
}

/** Choices that only allow or deny: whatever the question says, it is a permission. */
export const onlyYesOrNo = (values: readonly string[]) => values.length > 0 && values.every(yesOrNo)

/** Whether any of these texts makes the question one only the person answers, every time. */
export function sensitiveTexts(texts: readonly (string | undefined)[]): boolean {
  return texts.some((text) => {
    if (!text) return false
    const read = plain(text)

    return (
      WORD_PATTERN.test(read) ||
      PART_PATTERN.test(read) ||
      MONEY_PATTERN.test(read) ||
      redactSecretsSync(text) !== text
    )
  })
}

// A payment card's number inside any text, by its length, its first digits and its check digit, so
// that an invoice, a phone or a bank slip stays readable.
const SHAPES = [
  /\d{4}([ .\-\u00a0]{0,2})\d{4}\1\d{4}\1\d{1,7}(?!\d)/uy,
  /\d{4}([ .\-\u00a0]{1,2})\d{6}\1\d{4,5}(?!\d)/uy,
]
/** What the networks issue: the first digits, and how long the whole number is. */
const ISSUED: [RegExp, number[]][] = [
  [/^4/u, [16, 19]],
  [/^5|^2[2-7]/u, [16]],
  [/^3[47]/u, [15]],
  [/^3[0689]/u, [14]],
  [/^35|^6/u, [16, 17, 18, 19]],
]

function isCard(digits: string) {
  if (!ISSUED.some(([start, lengths]) => start.test(digits) && lengths.includes(digits.length)))
    return false
  let sum = 0

  for (let back = 1; back <= digits.length; back++) {
    const digit = Number(digits.at(-back)) * (back % 2 ? 1 : 2)

    sum += digit > 9 ? digit - 9 : digit
  }

  return sum % 10 === 0
}

function cardAt(text: string, at: number) {
  if (/[\d+]/u.test(text.charAt(at - 1))) return undefined

  for (const shape of SHAPES) {
    shape.lastIndex = at
    const found = shape.exec(text)?.[0]

    if (found && isCard(found.replace(/\D/gu, ''))) return found
  }

  return undefined
}

/** The text with only the last four digits of each card's number. */
export function withoutCardNumbers(text: string): string {
  let out = ''
  let at = 0

  while (at < text.length) {
    const card = cardAt(text, at)

    out += card ? `•••• ${card.slice(-4)}` : text.charAt(at)
    at += card?.length ?? 1
  }

  return out
}

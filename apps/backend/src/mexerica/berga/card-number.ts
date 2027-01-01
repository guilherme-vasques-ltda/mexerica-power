// A payment card's number inside any text, by its length, its first digits and its check digit, so
// that an invoice, a phone or a bank slip stays readable.
const GROUPED =
  /(?<![\d+])(?:\d{4}([ .\-\u00a0]{0,2})\d{4}\1\d{4}\1\d{1,7}|\d{4}([ .\-\u00a0]{1,2})\d{6}\2\d{4,5})(?!\d)/uy
const ISSUED =
  /^(?:4\d{15}(?:\d{3})?|(?:5\d|2[2-7])\d{14}|3[47]\d{13}|3[0689]\d{12}|(?:35|6\d)\d{14,17})$/u

function checks(digits: string) {
  const sum = [...digits].toReversed().reduce((total, char, index) => {
    const digit = Number(char) * (index % 2 ? 2 : 1)

    return total + (digit > 9 ? digit - 9 : digit)
  }, 0)

  return sum % 10 === 0
}

/** The text with only the last four digits of each card's number. */
export function withoutCardNumbers(text: string): string {
  let out = ''
  let at = 0

  while (at < text.length) {
    GROUPED.lastIndex = at
    const found = GROUPED.exec(text)?.[0]
    const digits = found?.replace(/\D/gu, '') ?? ''

    if (found && ISSUED.test(digits) && checks(digits)) {
      out += `•••• ${digits.slice(-4)}`
      at += found.length
    } else out += text[at++]
  }

  return out
}

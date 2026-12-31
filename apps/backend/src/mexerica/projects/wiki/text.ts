// Text hygiene for the Wiki: untrusted data cannot close its block, and contacts leave what the AI
// writes while its Markdown stays as it is.
const HIDDEN =
  /(?:(?![\n\t])\p{Cc}|[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}])+/gu
const PHONE = [
  /(?<!\d)\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)[\s.-]?)?\d{2,4}[\s.-]\d{3,4}[\s.-]?\d{3,4}(?!\d)/gu,
  /(?<!\d)\(\d{2,3}\)\s?\d{4,5}[\s.-]?\d{4}(?!\d)/gu,
  /(?<!\d)\d{2,3}\s\d{4,5}[\s.-]\d{4}(?!\d)/gu,
  /(?<!\d)\d{3}[-.]\d{3}[-.]\d{4}(?!\d)/gu,
]

export const untrusted = (text: string) =>
  ['<untrusted>', text.replaceAll('<', String.raw`\u003c`), '</untrusted>'].join('\n')

/** An address, but neither a package version nor the `git@` of a clone address. */
function hasEmail(word: string): boolean {
  const at = word.lastIndexOf('@')
  const domain = word
    .slice(at + 1)
    .split(/[^\w.-]/u)[0]
    ?.split('.')
    .filter(Boolean)

  return (
    at > 0 &&
    /\w$/u.test(word.slice(0, at)) &&
    !/\bgit$/u.test(word.slice(0, at)) &&
    (domain?.length ?? 0) > 1 &&
    /^[a-z]{2,}$/iu.test(domain?.at(-1) ?? '')
  )
}

/** The first plain line of a Markdown text, to call it something when it has no name. */
export function firstWords(markdown: string, max: number): string {
  const line = markdown.split('\n').find((row) => /^\p{L}/u.test(row)) ?? '…'
  const words = line
    .replaceAll(/\]\([^)]*\)/gu, '')
    .replaceAll(/[[*_`]/gu, '')
    .trim()

  return words.length > max ? `${words.slice(0, max - 1).trimEnd()}…` : words
}

export function stripContacts(text: string): string {
  let out = text
    .replaceAll('\r\n', '\n')
    .replaceAll(HIDDEN, '')
    .split(/(\s+)/u)
    .filter((part) => !hasEmail(part))
    .join('')

  for (const pattern of PHONE) out = out.replaceAll(pattern, '')

  return out
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replaceAll(/\n{3,}/gu, '\n\n')
    .trim()
}

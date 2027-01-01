// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Comparing words without case or accents, and still giving them back as they were said.
const LATIN = /\p{Script=Latin}/u
/** Letters with a mark that is part of them. */
const STRUCK: Record<string, string> = { ł: 'l', ø: 'o', đ: 'd', ß: 'ss', ı: 'i' }

/** Accents are kept in the scripts where a mark is part of the letter. */
function foldedParts(text: string): { text: string; from: number }[] {
  let from = 0
  let latin = false

  return Array.from(text, (char) => {
    const at = from

    from += char.length
    if (/\p{M}/u.test(char)) return { text: latin ? '' : char, from: at }
    const plain = char.normalize('NFD')

    latin = LATIN.test(plain)
    const bare = latin ? plain.replace(/\p{M}/gu, '') : char

    const lower = bare.toLowerCase().replace(/[’‘`´]/gu, "'")

    return { text: STRUCK[lower] ?? lower, from: at }
  })
}

export const fold = (text: string) =>
  foldedParts(text.normalize('NFC'))
    .map((part) => part.text)
    .join('')
    .replace(/\s+/gu, ' ')
    .trim()

export type Match = {
  /** What each named group held, as it was said. */
  groups: Record<string, string | undefined>
  start: number
  end: number
}

/** `pattern` is written already folded and needs the `d` flag. Null when it does not match. */
export function matchFolded(pattern: RegExp, said: string): Match | null {
  const text = said.normalize('NFC')
  const parts = foldedParts(text)
  const from: number[] = []
  let folded = ''

  for (const part of parts) {
    for (let unit = 0; unit < part.text.length; unit++) from.push(part.from)
    folded += part.text
  }
  from.push(text.length)
  const found = pattern.exec(folded)
  const whole = found?.indices?.[0]

  if (!found || !whole) return null
  const slice = (span: [number, number] | undefined) =>
    span && text.slice(from[span[0]], from[span[1]]).trim()
  const spans = Object.entries(found.indices?.groups ?? {})

  return {
    groups: Object.fromEntries(spans.map(([name, span]) => [name, slice(span)])),
    start: from[whole[0]]!,
    end: from[whole[1]]!,
  }
}

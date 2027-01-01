// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Matching that ignores case and accents and still gives back the words as they were said.

const marks = /(?=\p{M})\p{Diacritic}/gu
const foldChar = (char: string) =>
  char.normalize('NFKD').replace(marks, '').toLowerCase().replaceAll('’', "'")

export const fold = (text: string) => Array.from(text, foldChar).join('')

/** A template is a regex source with `{name}` groups. A space is a run of spaces, ` ?` maybe none. */
export const template = (source: string) =>
  new RegExp(
    `^(?:${fold(source)
      .replaceAll(' ?', '\\s*')
      .replaceAll(' ', '\\s+')
      .replace(/\{(\w+)\}/g, '(?<$1>.+?)')})$`,
    'du',
  )

/** The groups of the first template that takes the whole text, cut from the text itself. */
export function capture(templates: readonly RegExp[], text: string) {
  let folded = ''
  const from: number[] = []
  let at = 0

  for (const char of text) {
    for (const unit of foldChar(char).split('')) {
      folded += unit
      from.push(at)
    }
    at += char.length
  }
  from.push(at)
  for (const pattern of templates) {
    const groups = pattern.exec(folded)?.indices?.groups

    if (groups)
      return Object.fromEntries(
        Object.entries(groups).map(([name, range]) => [
          name,
          range ? text.slice(from[range[0]], from[range[1]]).trim() : '',
        ]),
      )
  }

  return null
}

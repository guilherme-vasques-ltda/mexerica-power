// Walks Markdown links without a backtracking regular expression.
export type LinkReplacer = (label: string, target: string) => string

export function mapLinks(text: string, replace: LinkReplacer): string {
  let out = ''
  let at = 0

  while (at < text.length) {
    const open = text.indexOf('[', at)

    if (open < 0) {
      out += text.slice(at)
      break
    }
    const close = text.indexOf(']', open + 1)

    if (close < 0 || text[close + 1] !== '(') {
      out += text.slice(at, Math.max(open + 1, close + 1))
      at = Math.max(open + 1, close + 1)
      continue
    }
    const end = text.indexOf(')', close + 2)

    if (end < 0) {
      out += text.slice(at)
      break
    }
    const label = text.slice(open + 1, close)
    const target = text.slice(close + 2, end)

    out += text.slice(at, open) + replace(label, target)
    at = end + 1
  }

  return out
}

export const isWikiTarget = (target: string) => {
  if (!target.startsWith('wiki:')) return false
  const id = target.slice(5)

  if (id.length === 0) return false
  for (const character of id)
    if (!(
      (character >= 'a' && character <= 'z') ||
      (character >= 'A' && character <= 'Z') ||
      (character >= '0' && character <= '9') ||
      character === '_' ||
      character === '-'
    ))
      return false

  return true
}

/** Link targets and raw HTML that a Markdown reader would activate, ignoring fenced text. */
export function activeDestinations(markdown: string): string[] {
  const outside = outsideFences(markdown)
  const links = [...outside.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map((match) => match[1] ?? '')
  const images = [...outside.matchAll(/!\[[^\]]*\]\([^)]+\)/g)].map((match) => match[0])
  const html = [...outside.matchAll(/<(?:img|a)\b[^>]*>/gi)].map((match) => match[0])
  const bare = [...outside.matchAll(/(?<![(])https?:\/\/[^\s)]+/g)].map((match) => match[0])

  return [...links, ...images, ...html, ...bare]
}

function fenceMark(row: string): string | undefined {
  if (!row.endsWith('text') || row.length < 7) return undefined
  const mark = row.slice(0, -4)

  for (const char of mark) if (char !== '`') return undefined

  return mark
}

function outsideFences(markdown: string): string {
  const kept: string[] = []
  let open = ''

  for (const row of markdown.split('\n')) {
    const mark = fenceMark(row)

    if (!open && mark) {
      open = mark
      continue
    }
    if (open && row === open) {
      open = ''
      continue
    }
    if (!open) kept.push(row)
  }

  return kept.join('\n')
}

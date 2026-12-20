// A line comparison of two texts for the version history (MEP-1307): `+ ` added, `- ` removed,
// `  ` kept. Past the cell budget it falls back to everything removed then everything added.
const MAX_CELLS = 4_000_000

export function lineDiff(before: string, after: string): string[] {
  const a = before.split('\n')
  const b = after.split('\n')
  let start = 0

  while (start < a.length && start < b.length && a[start] === b[start]) start += 1
  let endA = a.length
  let endB = b.length

  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1
    endB -= 1
  }
  const head = a.slice(0, start).map((line) => `  ${line}`)
  const tail = a.slice(endA).map((line) => `  ${line}`)
  const midA = a.slice(start, endA)
  const midB = b.slice(start, endB)

  if (midA.length * midB.length > MAX_CELLS)
    return [
      ...head,
      ...midA.map((line) => `- ${line}`),
      ...midB.map((line) => `+ ${line}`),
      ...tail,
    ]
  const width = midB.length + 1
  const table = new Uint32Array((midA.length + 1) * width)

  for (let i = midA.length - 1; i >= 0; i -= 1)
    for (let j = midB.length - 1; j >= 0; j -= 1)
      table[i * width + j] =
        midA[i] === midB[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0)
  const middle: string[] = []
  let i = 0
  let j = 0

  while (i < midA.length && j < midB.length) {
    if (midA[i] === midB[j]) {
      middle.push(`  ${midA[i] ?? ''}`)
      i += 1
      j += 1
    } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
      middle.push(`- ${midA[i] ?? ''}`)
      i += 1
    } else {
      middle.push(`+ ${midB[j] ?? ''}`)
      j += 1
    }
  }
  while (i < midA.length) middle.push(`- ${midA[i++] ?? ''}`)
  while (j < midB.length) middle.push(`+ ${midB[j++] ?? ''}`)

  return [...head, ...middle, ...tail]
}

/** A line of Markdown as a person reads it: no heading marks, bullets as dots, no bold stars. */
export function readableLine(text: string) {
  const heading = /^#{1,6}\s+/u.exec(text)
  const plain = (heading ? text.slice(heading[0].length) : text)
    .replace(/^(\s*)[-*+]\s+/u, '$1• ')
    .replaceAll(/\*\*(.+?)\*\*/gu, '$1')
    .replaceAll(/`([^`]+)`/gu, '$1')

  return { plain, heading: Boolean(heading) }
}

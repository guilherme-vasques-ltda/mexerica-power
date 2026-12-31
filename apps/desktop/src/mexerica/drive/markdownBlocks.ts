export type BlockKind = 'table' | 'fence' | 'list' | 'other'
/** A piece of a document: the separator before it and its text, without the last line break. */
export type Piece = { before: string; text: string }
export type Block = Piece & { kind: BlockKind }

// A backtick fence has no other backtick on its line.
const FENCE = /^[ \t]*(?:(`{3,})[^`]*$|(~{3,}))/
const ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/

const linesOf = (source: string) => (source ? source.split(/(?<=\n)/) : [])
const bare = (line: string) => line.replace(/\r?\n$/, '')
const blank = (line: string) => /^[ \t\r]*$/.test(line)

function startsTable(lines: string[], at: number) {
  const divider = lines[at + 1] ?? ''

  return (
    (lines[at] ?? '').includes('|') &&
    !ITEM.test(lines[at] ?? '') &&
    divider.includes('|') &&
    divider.includes('-') &&
    /^[|: \t\r-]+$/.test(divider)
  )
}

function fenceEnd(lines: string[], at: number, mark: string) {
  const closing = new RegExp(`^[ \\t]*${mark[0] ?? ''}{${String(mark.length)},}[ \\t\\r]*$`)
  let end = at + 1

  while (end < lines.length && !closing.test(lines[end] ?? '')) end += 1

  return Math.min(end + 1, lines.length)
}

function blockAt(lines: string[], at: number): { kind: BlockKind; end: number } {
  const first = lines[at] ?? ''
  const fence = FENCE.exec(first)

  if (fence) return { kind: 'fence', end: fenceEnd(lines, at, fence[1] ?? fence[2] ?? '') }
  let kind: BlockKind = startsTable(lines, at) ? 'table' : 'other'

  if (ITEM.test(first)) kind = 'list'
  let end = at + 1

  while (end < lines.length) {
    const line = lines[end] ?? ''

    if (blank(line) || FENCE.test(line)) break
    if (kind !== 'list' && ITEM.test(line)) break
    if (kind !== 'table' && startsTable(lines, end)) break
    end += 1
  }

  return { kind, end }
}

/** Splits Markdown without losing anything: each block's `before` and `text`, then `tail`, give the
 *  source back exactly. */
export function splitBlocks(source: string): { blocks: Block[]; tail: string } {
  const lines = linesOf(source)
  const plain = lines.map(bare)
  const blocks: Block[] = []
  let before = ''
  let at = 0

  while (at < lines.length) {
    if (blank(plain[at] ?? '')) {
      before += lines[at] ?? ''
      at += 1
      continue
    }
    const { kind, end } = blockAt(plain, at)
    let last = end

    // An unclosed fence runs to the end: its trailing blank lines belong to the tail.
    while (blank(plain[last - 1] ?? '')) last -= 1
    const raw = lines.slice(at, last).join('')
    const text = raw.endsWith('\n') ? bare(raw) : raw

    blocks.push({ kind, before, text })
    before = raw.slice(text.length)
    at = last
  }

  return { blocks, tail: before }
}

/** The items of a list block, each with its continuation lines. */
export function listItems(text: string): Piece[] {
  const items: string[] = []

  for (const line of linesOf(text))
    if (!items.length || ITEM.test(bare(line))) items.push(line)
    else items[items.length - 1] += line
  let before = ''

  return items.map((raw) => {
    const item = { before, text: raw.endsWith('\n') ? bare(raw) : raw }

    before = raw.slice(item.text.length)

    return item
  })
}

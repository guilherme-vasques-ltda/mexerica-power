// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type DiffRowKind = 'hunk' | 'add' | 'del' | 'context' | 'noNewline'

export type DiffRow = {
  kind: DiffRowKind
  text: string
  oldLine: number | null
  newLine: number | null
}

export type DiffSide = 'left' | 'right' | 'unified'

export type SideBySideRow =
  | { kind: 'hunk'; row: DiffRow }
  | { kind: 'noNewline'; row: DiffRow }
  | { kind: 'lines'; left: DiffRow | null; right: DiffRow | null }

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

export function parseUnifiedDiff(patch: string): DiffRow[] {
  const start = patch.indexOf('@@')

  if (start < 0) return []
  const lines = patch.slice(start).split('\n')

  if (lines.at(-1) === '') lines.pop()
  const rows: DiffRow[] = []
  let oldLine = 0
  let newLine = 0

  for (const line of lines) {
    const header = HUNK_HEADER.exec(line)

    if (header) {
      oldLine = Number(header[1])
      newLine = Number(header[2])
      rows.push({ kind: 'hunk', text: line, oldLine: null, newLine: null })
      continue
    }
    if (line.startsWith('+')) {
      rows.push({ kind: 'add', text: line.slice(1), oldLine: null, newLine: newLine++ })
      continue
    }
    if (line.startsWith('-')) {
      rows.push({ kind: 'del', text: line.slice(1), oldLine: oldLine++, newLine: null })
      continue
    }
    if (line.startsWith('\\')) {
      rows.push({ kind: 'noNewline', text: line, oldLine: null, newLine: null })
      continue
    }
    if (line.startsWith(' ')) {
      rows.push({
        kind: 'context',
        text: line.slice(1),
        oldLine: oldLine++,
        newLine: newLine++,
      })
    }
  }

  return rows
}

function flushBlock(block: DiffRow[], result: SideBySideRow[]) {
  if (block.length === 0) return
  const deletions = block.filter((row) => row.kind === 'del')
  const additions = block.filter((row) => row.kind === 'add')
  const count = Math.max(deletions.length, additions.length)

  for (let index = 0; index < count; index += 1) {
    result.push({
      kind: 'lines',
      left: deletions[index] ?? null,
      right: additions[index] ?? null,
    })
  }
}

export function buildSideBySide(rows: DiffRow[]): SideBySideRow[] {
  const result: SideBySideRow[] = []
  let block: DiffRow[] = []

  for (const row of rows) {
    if (row.kind === 'del' || row.kind === 'add') {
      block.push(row)
      continue
    }
    flushBlock(block, result)
    block = []
    if (row.kind === 'hunk') result.push({ kind: 'hunk', row })
    else if (row.kind === 'noNewline') result.push({ kind: 'noNewline', row })
    else result.push({ kind: 'lines', left: row, right: row })
  }
  flushBlock(block, result)

  return result
}

/** Height of a file's rows before they are drawn; lines that wrap side by side make it taller. */
export function diffBodyHeight(patch: string | undefined, layout: 'stacked' | 'side-by-side') {
  const rows = parseUnifiedDiff(patch ?? '')

  return (layout === 'stacked' ? rows : buildSideBySide(rows)).length * 20 + 8
}

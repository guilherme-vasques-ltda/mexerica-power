// Grid and monospace-width helpers for table clipboard serialization.
const TABLE_SECTION_TAGS = new Set(['THEAD', 'TBODY', 'TFOOT'])
const WIDE_RANGES: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
  [0x2329, 0x232a],
  [0x2e80, 0x303e],
  [0x3040, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f300, 0x1faff],
  [0x20000, 0x2fffd],
  [0x30000, 0x3fffd],
]

export function tableCellSpan(
  cell: Element,
  prop: 'colSpan' | 'rowSpan',
  attr: 'colspan' | 'rowspan',
): number {
  const span = (cell as Partial<HTMLTableCellElement>)[prop]

  if (typeof span === 'number') return span
  const parsed = Number.parseInt(cell.getAttribute(attr) ?? '', 10)

  return Number.isNaN(parsed) || parsed < 0 ? 1 : parsed
}

export function tableSections(table: Element): { tag: string; rows: Element[] }[] {
  const sections: { tag: string; rows: Element[] }[] = []
  let loose: Element[] = []
  const flush = () => {
    if (loose.length > 0) sections.push({ tag: 'tbody', rows: loose })
    loose = []
  }

  for (const child of table.children) {
    const tag = child.tagName.toUpperCase()

    if (tag === 'TR') loose.push(child)
    else if (TABLE_SECTION_TAGS.has(tag)) {
      flush()
      sections.push({
        tag: tag.toLowerCase(),
        rows: [...child.children].filter((r) => r.tagName.toUpperCase() === 'TR'),
      })
    }
  }
  flush()

  return sections
}

export function buildTableGrid(
  table: Element,
  readCellText: (cell: Element) => string,
): { text: string; cell: Element }[][] {
  const all = tableSections(table)
  const groups = [...all.filter((s) => s.tag !== 'tfoot'), ...all.filter((s) => s.tag === 'tfoot')]
  const grid: { slots: { text: string; cell: Element }[]; hasCells: boolean }[] = []

  for (const group of groups) {
    const start = grid.length

    for (const _row of group.rows) grid.push({ slots: [], hasCells: false })
    group.rows.forEach((row, offset) => {
      const gridRow = grid[start + offset]
      let col = 0

      for (const cell of row.children) {
        if (!['TH', 'TD'].includes(cell.tagName.toUpperCase())) continue
        gridRow.hasCells = true
        while (col in gridRow.slots) col++
        const text = readCellText(cell)
        const colSpan = Math.max(1, tableCellSpan(cell, 'colSpan', 'colspan'))
        const remaining = group.rows.length - offset
        const rowSpan = Math.min(tableCellSpan(cell, 'rowSpan', 'rowspan') || remaining, remaining)

        for (let d = 0; d < rowSpan; d++) {
          for (let a = 0; a < colSpan; a++) {
            grid[start + offset + d].slots[col + a] = {
              text: d === 0 && a === 0 ? text : '',
              cell,
            }
          }
        }
        col += colSpan
      }
    })
  }

  return grid.filter((r) => r.hasCells).map((r) => r.slots)
}

export function monospaceWidth(value: string): number {
  let width = 0

  for (const char of value) {
    const cp = char.codePointAt(0) ?? 0

    if ((cp >= 0x0300 && cp <= 0x036f) || (cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0x200d) continue
    width += WIDE_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi) ? 2 : 1
  }

  return width
}

export function padToWidth(text: string, width: number, align: string): string {
  const gap = Math.max(0, width - monospaceWidth(text))

  if (align === 'right') return ' '.repeat(gap) + text
  if (align === 'center') {
    const left = Math.floor(gap / 2)

    return ' '.repeat(left) + text + ' '.repeat(gap - left)
  }

  return text + ' '.repeat(gap)
}

export function codeFenceFor(code: string): string {
  const runs = code.match(/`{3,}/g) ?? []
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0)

  return '`'.repeat(Math.max(3, longest + 1))
}

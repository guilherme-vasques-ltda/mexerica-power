import { itemValue } from './visualListSource.ts'

import type { Block } from './visualDocument.ts'

// Markdown gives items, rows and blocks no identity. When the text changes from outside, what had the
// focus is found again by what it holds, and only when exactly one holds it before and after.

type Unit = { id: number; field: string; text: string }

/** Everything of one kind: the list items, the table rows or whole blocks as text. */
function units(blocks: Block[], field: string): Unit[] {
  if (field === 'text') return blocks.map(({ id, text }) => ({ id, field, text }))

  return blocks.flatMap((block) => {
    if (field.startsWith('i') && block.kind === 'list')
      return block.items.map((item, index) => ({
        id: block.id,
        field: `i${String(index)}`,
        text: itemValue(item),
      }))
    if (field.startsWith('c') && block.kind === 'table')
      return [block.table.header, ...block.table.rows].map((row, index) => ({
        id: block.id,
        field: `c${String(index - 1)}`,
        text: row.cells.join('') && JSON.stringify(row.cells),
      }))

    return []
  })
}

/** Where the field of block `id` is after the change, or null when that cannot be told. */
export function follow(before: Block[], after: Block[], id: number, field: string) {
  // A cell is found by its row; it keeps its column.
  const [row = '', column] = field.split('.')
  const old = units(before, field)
  const text = old.find((unit) => unit.id === id && unit.field === row)?.text

  // Nothing tells one empty item or row from another.
  if (!text || old.filter((unit) => unit.text === text).length !== 1) return null
  const [found, another] = units(after, field).filter((unit) => unit.text === text)

  if (!found || another) return null

  return { id: found.id, field: column === undefined ? found.field : `${found.field}.${column}` }
}

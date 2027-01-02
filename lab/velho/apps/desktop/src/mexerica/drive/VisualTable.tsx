import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { VisualTableRow } from './VisualTableRow'
import { addColumn, addRow, columnName, removeColumn, removeRow } from './visualTableSource'

import type { VisualActions } from './useVisualDocument'
import type { Block } from './visualDocument'
import type { Cell } from './VisualTableRow'
import type { Table } from './visualTableSource'

export function VisualTable({
  block,
  locked,
  actions,
}: {
  block: Extract<Block, { kind: 'table' }>
  locked: boolean
  actions: VisualActions
}) {
  const { header, divider, rows } = block.table
  const [cell, setCell] = useState<Cell>({ row: -1, column: 0 })
  const width = header.cells.length
  const column = Math.min(cell.column, width - 1)
  // The row of the last cell used, else the last one.
  const row = cell.row >= 0 && cell.row < rows.length ? cell.row : rows.length - 1
  const shared = {
    id: block.id,
    header,
    divider,
    rows: rows.length,
    locked,
    actions,
    onCell: setCell,
  }

  function change(make: (table: Table) => Table, at: Cell) {
    setCell(at)
    actions.change(
      block.id,
      (current) => (current.kind === 'table' ? { table: make(current.table) } : null),
      { id: block.id, field: `c${String(at.row)}.${String(at.column)}` },
    )
  }

  return (
    <>
      <div className="max-w-full overflow-x-auto" role="group" aria-label={t('Table')}>
        <table className="border-collapse">
          <thead className="bg-surface-sunken/60">
            <VisualTableRow {...shared} index={-1} row={header} />
          </thead>
          <tbody>
            {rows.map((entry, index) => (
              // Rows have no identity of their own in Markdown.
              <VisualTableRow key={index} {...shared} index={index} row={entry} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-1">
        <Button
          size="xs"
          variant="ghost"
          disabled={locked}
          onClick={() =>
            change((table) => addRow(table, row + 1, actions.eol()), { row: row + 1, column })
          }
        >
          <Plus className="size-3.5" />
          {t('Add row')}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          disabled={locked}
          onClick={() =>
            change((table) => addColumn(table, column + 1), { row: -1, column: column + 1 })
          }
        >
          <Plus className="size-3.5" />
          {t('Add column')}
        </Button>
        {row >= 0 && (
          <Button
            size="xs"
            variant="ghost"
            disabled={locked}
            onClick={() =>
              change((table) => removeRow(table, row), {
                row: Math.min(row, rows.length - 2),
                column,
              })
            }
          >
            <Minus className="size-3.5" />
            {t('Remove row {n}', { n: row + 1 })}
          </Button>
        )}
        {width > 1 && (
          <Button
            size="xs"
            variant="ghost"
            disabled={locked}
            onClick={() =>
              change((table) => removeColumn(table, column), {
                row: -1,
                column: Math.max(0, column - 1),
              })
            }
          >
            <Minus className="size-3.5" />
            {t('Remove column {name}', {
              name: columnName(header, column) || String(column + 1),
            })}
          </Button>
        )}
      </div>
    </>
  )
}

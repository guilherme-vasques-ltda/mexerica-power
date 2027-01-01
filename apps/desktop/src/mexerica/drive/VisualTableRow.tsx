import clsx from 'clsx'
import { memo } from 'react'

import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { alignment, columnName, fillCells, setCell, spreadsheetCells } from './visualTableSource'

import type { VisualActions } from './useVisualDocument'
import type { Align, Row, Table } from './visualTableSource'
import type { ClipboardEvent, KeyboardEvent } from 'react'

export type Cell = { row: number; column: number }
type Props = {
  id: number
  /** -1 is the header. */
  index: number
  row: Row
  header: Row
  divider: Row
  rows: number
  locked: boolean
  actions: VisualActions
  onCell: (cell: Cell) => void
}

const ALIGN: Record<Align, string> = { start: 'text-start', center: 'text-center', end: 'text-end' }
const field = (row: number, column: number) => `c${String(row)}.${String(column)}`

function cellActions({ id, index, rows, actions }: Props, column: number) {
  const update = (make: (table: Table) => Table, focus?: string) =>
    actions.change(
      id,
      (block) => (block.kind === 'table' ? { table: make(block.table) } : null),
      focus ? { id, field: focus } : undefined,
    )

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    if (event.metaKey || event.ctrlKey) return
    event.preventDefault()
    if (index + 1 >= rows) return
    event.currentTarget
      .closest('table')
      ?.querySelector<HTMLElement>(`[data-field="${field(index + 1, column)}"]`)
      ?.focus()
  }

  function paste(event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData('text/plain')

    // Plain words go in the field as usual; a field would glue the lines together.
    if (!/[\t\r\n]/.test(text)) return
    event.preventDefault()
    const { value, selectionStart, selectionEnd } = event.currentTarget

    if (text.includes('\t')) {
      const header = index < 0

      update((table) => {
        const grid = spreadsheetCells(text)

        if (!header) return fillCells(table, index, column, grid, actions.eol())
        const [first = [], ...rest] = grid
        const named = first.reduce(
          (next, cell, across) =>
            setCell(ensureColumns(next, column + across), -1, column + across, cell),
          table,
        )

        return rest.length ? fillCells(named, 0, column, rest, actions.eol()) : named
      })

      return
    }
    const line = text
      .split(/\r\n|\r|\n/)
      .filter(Boolean)
      .join(' ')
    const start = selectionStart ?? value.length
    const next = value.slice(0, start) + line + value.slice(selectionEnd ?? start)

    update((table) => setCell(table, index, column, next))
  }

  const ensureColumns = (table: Table, at: number) =>
    at < table.header.cells.length ? table : fillCells(table, 0, at, [['']], actions.eol())

  return { update, keyDown, paste }
}

export const VisualTableRow = memo(function VisualTableRow(props: Props) {
  const { index, row, header, divider, locked, onCell } = props
  const Tag = index < 0 ? 'th' : 'td'

  return (
    <tr>
      {header.cells.map((_, column) => {
        const { update, keyDown, paste } = cellActions(props, column)
        const name =
          index < 0
            ? t('Column {n} name', { n: column + 1 })
            : t('{column}, row {row}', {
                column: columnName(header, column) || t('Column {n}', { n: column + 1 }),
                row: index + 1,
              })

        return (
          <Tag key={column} className="border border-line-control p-0 font-normal">
            <InputGroup className="flex">
              <InputGroupInput
                data-field={field(index, column)}
                dir="auto"
                className={clsx(
                  'max-w-96 min-w-32 px-2 py-1.5 text-sm [field-sizing:content]',
                  index < 0 && 'font-medium',
                  ALIGN[alignment(divider.cells[column] ?? '')],
                )}
                aria-label={name}
                readOnly={locked}
                value={row.cells[column] ?? ''}
                onFocus={() => onCell({ row: index, column })}
                onChange={(event) => {
                  const { value } = event.target

                  update((table) => setCell(table, index, column, value))
                }}
                onKeyDown={keyDown}
                onPaste={paste}
              />
            </InputGroup>
          </Tag>
        )
      })}
    </tr>
  )
})

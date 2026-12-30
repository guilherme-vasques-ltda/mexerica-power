import { useVirtualizer } from '@tanstack/react-virtual'
import { useMemo, useRef } from 'react'

import { Button } from '../components/ui/button'
import { t } from '../i18n'
import { columnName } from '../lib/xlsxXml'
import { useCellSelection } from '../mexerica/spreadsheet/useCellSelection'

import type { XlsxSheet } from '../lib/xlsxXml'

/** Virtual rows with Excel column/row coordinates. */
export function SpreadsheetTable({ sheet }: { sheet: XlsxSheet }) {
  const scroller = useRef<HTMLDivElement>(null)
  const widths = useMemo(() => columnWidths(sheet.rows, sheet.columns), [sheet])
  const virtualizer = useVirtualizer({
    count: sheet.rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 28,
    overscan: 10,
    scrollPaddingEnd: 28,
  })
  const selection = useCellSelection(sheet, (row) => virtualizer.scrollToIndex(row))
  const { bounds } = selection
  const items = virtualizer.getVirtualItems()
  const top = items[0]?.start ?? 0
  const bottom = items.length ? virtualizer.getTotalSize() - items[items.length - 1].end : 0
  const cell = 'truncate whitespace-nowrap border-b border-r border-line-control px-2 text-start'

  if (!sheet.rows.length) return <p className="p-4 text-sm text-tertiary">{t('No data')}</p>

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        <table
          ref={selection.grid}
          tabIndex={0}
          role="grid"
          aria-multiselectable
          aria-rowcount={sheet.rows.length + 1}
          aria-colcount={sheet.columns + 1}
          aria-label={sheet.name}
          aria-activedescendant={
            items.some(({ index }) => index === selection.activeRow)
              ? (selection.activeId ?? undefined)
              : undefined
          }
          onKeyDown={selection.onKeyDown}
          className="select-none table-fixed border-separate border-spacing-0 text-xs text-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-line-focus"
          style={{ width: `${String(6 + widths.reduce((a, b) => a + b, 0))}ch` }}
        >
          <colgroup>
            <col style={{ width: '6ch' }} />
            {widths.map((width, i) => (
              <col key={i} style={{ width: `${String(width)}ch` }} />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-10 bg-surface-sunken text-main">
            <tr aria-rowindex={1} style={{ height: 28 }}>
              <th className={cell}>#</th>
              {widths.map((_, i) => (
                <th key={i} className={cell} scope="col">
                  {columnName(i)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {top > 0 && <tr style={{ height: top }} aria-hidden />}
            {items.map((item) => (
              <tr
                key={item.key}
                aria-rowindex={item.index + 2}
                style={{ height: 28 }}
                className="hover:bg-state-hover"
              >
                <th scope="row" className={`${cell} bg-surface-sunken text-tertiary`}>
                  {item.index + 1}
                </th>
                {widths.map((_, column) => {
                  const address = { row: item.index, column }
                  const id = selection.cellId(address)
                  const selected =
                    bounds !== null &&
                    address.row >= bounds.firstRow &&
                    address.row <= bounds.lastRow &&
                    column >= bounds.firstColumn &&
                    column <= bounds.lastColumn

                  return (
                    <td
                      key={column}
                      id={id}
                      role="gridcell"
                      aria-selected={selected}
                      className={`${cell}${selected ? ' bg-state-selected text-main' : ''}${
                        id === selection.activeId
                          ? ' outline outline-1 -outline-offset-1 outline-line-focus'
                          : ''
                      }`}
                      title={sheet.rows[item.index][column]}
                      onMouseDown={(event) => selection.startSelection(event, address)}
                      onMouseEnter={(event) => selection.extendSelection(event, address)}
                    >
                      {sheet.rows[item.index][column] ?? ''}
                    </td>
                  )
                })}
              </tr>
            ))}
            {bottom > 0 && <tr style={{ height: bottom }} aria-hidden />}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-control px-3 py-1.5 text-xs text-tertiary">
        <span>
          {t('{rows} rows · {columns} columns', {
            rows: String(sheet.rows.length),
            columns: String(sheet.columns),
          })}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={!bounds}
          onClick={() => void selection.copy()}
        >
          {t('Copy cells')}
        </Button>
      </div>
    </div>
  )
}

/** Sample bounded rows to size columns without measuring every cell in the DOM. */
function columnWidths(rows: readonly string[][], columns: number): number[] {
  const widths = Array.from({ length: columns }, () => 4)

  for (const row of rows.slice(0, 200)) {
    row.forEach((cell, i) => {
      widths[i] = Math.min(40, Math.max(widths[i], cell.length))
    })
  }

  return widths.map((width) => width + 4)
}

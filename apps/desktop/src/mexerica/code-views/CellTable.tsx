import { t } from '../../i18n'

import { ShowMore } from './ShowMore'
import { COLUMNS, usePart } from './usePart'

import type { ReactNode } from 'react'

/** Rows and columns in the chat's table, a part at a time. */
export function CellTable({
  columns,
  count,
  cell,
}: {
  columns: string[]
  count: number
  cell: (row: number, column: number) => ReactNode
}) {
  const { shown, more } = usePart(count)
  const across = usePart(columns.length, COLUMNS)
  const drawn = columns.slice(0, across.shown)

  return (
    <>
      <div className="overflow-x-auto rounded-md border border-line-control bg-surface scrollbar-thin">
        <table className="w-full border-separate border-spacing-0 text-[13px]">
          <thead className="bg-surface-sunken/60">
            <tr>
              {drawn.map((name, i) => (
                <th
                  key={i}
                  className="whitespace-nowrap border-b border-line-control px-2.5 py-1.5 text-start font-medium text-main"
                >
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: Math.min(shown, count) }, (_, row) => (
              <tr key={row}>
                {drawn.map((_, column) => (
                  <td
                    key={column}
                    className="min-w-16 max-w-80 border-b border-line-control/60 px-2.5 py-1.5 align-top text-main [tr:last-child_&]:border-b-0"
                  >
                    {cell(row, column)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {across.more && (
        <ShowMore
          onClick={across.more}
          label={t('Show more columns ({n} left)', { n: String(columns.length - drawn.length) })}
        />
      )}
      {more && <ShowMore onClick={more} />}
    </>
  )
}

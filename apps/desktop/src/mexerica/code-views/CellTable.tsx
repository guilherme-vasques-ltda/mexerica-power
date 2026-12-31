import { ShowMore } from './ShowMore'
import { usePart } from './usePart'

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

  return (
    <>
      <div className="overflow-x-auto rounded-md border border-line-control bg-surface scrollbar-thin">
        <table className="w-full border-separate border-spacing-0 text-[13px]">
          <thead className="bg-surface-sunken/60">
            <tr>
              {columns.map((name, i) => (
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
                {columns.map((_, column) => (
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
      {more && <ShowMore onClick={more} />}
    </>
  )
}

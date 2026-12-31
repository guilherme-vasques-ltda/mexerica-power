import { clsx } from 'clsx'
import { ChevronRight } from 'lucide-react'
import { useId, useMemo, useState } from 'react'

import { asTable, isNested, sizeOf } from '../../../../../packages/code-detect/src/nodes'
import { t } from '../../i18n'

import { CellTable } from './CellTable'
import { ShowMore } from './ShowMore'
import { usePart } from './usePart'

import type { DataNode } from '../../../../../packages/code-detect/src/nodes'

const LONG_TEXT = 1000
const OPEN_DEPTH = 2
const OPEN_SIZE = 20

function Value({ text, bare = false }: { text: string; bare?: boolean }) {
  const [whole, setWhole] = useState(false)
  const long = text.length > LONG_TEXT * 1.5

  if (!text) return <span className="text-tertiary">{bare ? '' : '""'}</span>

  return (
    <span className={clsx('whitespace-pre-wrap [overflow-wrap:anywhere]', bare && 'tabular-nums')}>
      {long && !whole ? `${text.slice(0, LONG_TEXT)}…` : text}
      {long && !whole && <ShowMore onClick={() => setWhole(true)} />}
    </span>
  )
}

/** A name with a value beside it, or with a group under it that opens and closes. */
function Entry({ name, node, depth }: { name: string; node: DataNode; depth: number }) {
  const size = sizeOf(node)
  const [open, setOpen] = useState(depth < OPEN_DEPTH && size <= OPEN_SIZE)
  const id = useId()

  if (!isNested(node) || size === 0)
    return (
      <div className="flex flex-wrap gap-x-2 py-0.5 ps-5">
        {name && <span className="text-tertiary">{name}</span>}
        <span className="min-w-0 text-main">
          {node.kind === 'value' ? (
            <Value {...node} />
          ) : (
            <span className="text-tertiary">{t('Empty')}</span>
          )}
        </span>
      </div>
    )

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((now) => !now)}
        className="flex w-full items-center gap-1 rounded py-0.5 text-start hover:bg-state-hover"
      >
        <ChevronRight
          aria-hidden
          className={clsx(
            'h-3.5 w-3.5 shrink-0 text-tertiary rtl:-scale-x-100',
            open && 'rotate-90 rtl:rotate-90',
          )}
        />
        <span className="font-medium text-main">{name}</span>
        <span className="text-[12px] text-tertiary">{t('{count} items', { count: size })}</span>
      </button>
      {open && (
        <div id={id} className="ms-[7px] border-s border-line-control/50 ps-2">
          <DataTree node={node} depth={depth + 1} />
        </div>
      )}
    </div>
  )
}

/** Data as names and values. A list of similar items is a table. */
export function DataTree({ node, depth = 0 }: { node: DataNode; depth?: number }) {
  const { shown, more } = usePart(sizeOf(node))
  const table = useMemo(() => (node.kind === 'list' ? asTable(node.items) : null), [node])

  if (node.kind === 'value') return <Value {...node} />
  if (table)
    return (
      <CellTable
        columns={table.columns}
        count={table.rows.length}
        cell={(row, column) => {
          const value = table.rows[row]?.[column]

          if (!value) return null

          return value.kind === 'value' ? (
            <Value {...value} />
          ) : (
            <Entry name="" node={value} depth={OPEN_DEPTH} />
          )
        }}
      />
    )
  const entries: [string, DataNode][] =
    node.kind === 'group'
      ? node.entries.slice(0, shown)
      : node.items.slice(0, shown).map((item, i) => [node.of ?? String(i + 1), item])

  return (
    <div>
      {entries.map(([name, value], i) => (
        // A name may repeat, so only the place tells one from another.
        <Entry key={i} name={name} node={value} depth={depth} />
      ))}
      {more && <ShowMore onClick={more} />}
    </div>
  )
}

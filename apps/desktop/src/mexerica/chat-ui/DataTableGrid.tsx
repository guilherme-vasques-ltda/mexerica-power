import clsx from 'clsx'
import { ArrowDown, ArrowUp, ArrowUpDown, ExternalLink, Link2, PanelRight } from 'lucide-react'
import { useContext, useState } from 'react'

import { ChatLinkMenuContext, isChatMenuLink } from '../../components/agent/chatLinkMenuContext'
import { ContextMenu } from '../../components/ContextMenu'
import { locale, t } from '../../i18n'
import { linkClickMode } from '../../lib/linkClickMode'
import { isMac } from '../../lib/platform'

import { columnAlignment, formatCellDisplay, isNumericColumn } from './dataTableLogic'

import type { SortState } from './tableSort'
import type { ContextMenuItem } from '../../components/ContextMenu'
import type { DataTableAlignment, DataTableColumn, DataTableRow } from '@mexerica/chat-ui'
import type { MouseEvent } from 'react'

function alignClass(align: DataTableAlignment): string {
  if (align === 'right') return 'text-right'
  if (align === 'center') return 'text-center'

  return 'text-left'
}

/** Link cell wired to the app's standard link-click and right-click context menu flow. */
export function DataTableLink({ href, label }: { href: string; label: string }) {
  const menuActions = useContext(ChatLinkMenuContext)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!menuActions?.open) return
    const mode = linkClickMode(event, isMac)

    if (!mode) return
    if (menuActions.open(href, mode === 'beside')) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  const handleContextMenu = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!menuActions || !isChatMenuLink(href)) return
    event.preventDefault()
    event.stopPropagation()
    setMenu({ x: event.clientX, y: event.clientY })
  }

  const items: ContextMenuItem[] = menuActions
    ? [
        {
          key: 'open-in-app',
          label: t('Open in Nuphos'),
          icon: PanelRight,
          onSelect: () => menuActions.openInApp(href),
        },
        {
          key: 'open-external',
          label: t('Open in external browser'),
          icon: ExternalLink,
          onSelect: () => menuActions.openExternal(href),
        },
        { key: 'sep', separator: true },
        {
          key: 'copy-link',
          label: t('Copy link'),
          icon: Link2,
          onSelect: () => menuActions.copyLink(href),
        },
      ]
    : []

  return (
    <>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        className="inline-flex items-center gap-1 text-action-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <span>{label}</span>
        <ExternalLink aria-hidden="true" className="size-3 shrink-0" strokeWidth={2} />
      </a>
      {menu && items.length > 0 && (
        <ContextMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />
      )}
    </>
  )
}

function SortIcon({ active, direction }: { active: boolean; direction?: 'asc' | 'desc' }) {
  if (active && direction === 'asc') {
    return <ArrowUp aria-hidden="true" className="size-3.5 shrink-0 text-main" strokeWidth={2} />
  }
  if (active && direction === 'desc') {
    return <ArrowDown aria-hidden="true" className="size-3.5 shrink-0 text-main" strokeWidth={2} />
  }

  return (
    <ArrowUpDown
      aria-hidden="true"
      className="size-3.5 shrink-0 text-tertiary/70"
      strokeWidth={2}
    />
  )
}

export function DataTableGrid({
  columns,
  rows,
  currency,
  sort,
  onSort,
  emptyLabel,
}: {
  columns: readonly DataTableColumn[]
  rows: readonly DataTableRow[]
  currency?: string
  sort: SortState
  onSort: (columnIndex: number) => void
  emptyLabel: string
}) {
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full border-separate border-spacing-0 text-[13.5px]">
        <thead>
          <tr className="bg-surface-sunken/40">
            {columns.map((col, idx) => {
              const align = columnAlignment(col)
              const active = sort?.column === idx
              const ariaSort = active
                ? sort.direction === 'asc'
                  ? 'ascending'
                  : 'descending'
                : 'none'

              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={ariaSort}
                  className={clsx(
                    'whitespace-nowrap border-b border-line-control px-3 py-2 text-[12px] font-medium text-secondary',
                    alignClass(align),
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onSort(idx)}
                    className={clsx(
                      'inline-flex items-center gap-1 rounded px-0.5 py-0.5 text-inherit hover:text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                      align === 'right' && 'flex-row-reverse',
                    )}
                  >
                    <span>{col.label}</span>
                    <SortIcon active={active} direction={sort?.direction} />
                  </button>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length}
                className="px-3 py-6 text-center text-[13px] text-tertiary"
              >
                {emptyLabel}
              </td>
            </tr>
          ) : (
            rows.map((row, rowIdx) => (
              <tr
                key={rowIdx}
                className="border-b border-line-control/50 last:border-b-0 hover:bg-surface-hover/50"
              >
                {columns.map((col) => {
                  const align = columnAlignment(col)
                  const formatted = formatCellDisplay(row[col.key], col, currency, locale)

                  return (
                    <td
                      key={col.key}
                      className={clsx(
                        'whitespace-nowrap border-b border-line-control/40 px-3 py-2 text-main',
                        alignClass(align),
                        isNumericColumn(col) && 'tabular-nums',
                        formatted.kind === 'empty' && 'text-tertiary',
                      )}
                    >
                      {formatted.kind === 'link' ? (
                        <DataTableLink href={formatted.url} label={formatted.label} />
                      ) : (
                        formatted.text
                      )}
                    </td>
                  )
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}

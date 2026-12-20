import clsx from 'clsx'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { Children, cloneElement, isValidElement } from 'react'

import { t } from '../../i18n'

import { sortedRowIndices } from './tableSort'

import type { SortState } from './tableSort'
import type { CSSProperties, ReactElement, ReactNode } from 'react'

type ElementWithNodeProps = {
  children?: ReactNode
  node?: { tagName?: string }
  style?: CSSProperties
}

function getElementTag(element: ReactElement): string | null {
  if (typeof element.type === 'string') return element.type.toLowerCase()
  const props = element.props as ElementWithNodeProps | undefined

  return typeof props?.node?.tagName === 'string' ? props.node.tagName.toLowerCase() : null
}

function extractNodeText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractNodeText).join('')
  if (isValidElement(node)) {
    const props = node.props as ElementWithNodeProps | undefined

    return extractNodeText(props?.children)
  }

  return ''
}

function getAriaSort(sort: SortState, colIndex: number): 'ascending' | 'descending' | 'none' {
  if (sort?.column !== colIndex) return 'none'

  return sort.direction === 'asc' ? 'ascending' : 'descending'
}

function renderSortIcon(sort: SortState, colIndex: number): ReactElement {
  const isActive = sort?.column === colIndex
  const iconClass = clsx(
    'size-3 shrink-0 transition-opacity',
    isActive
      ? 'text-primary opacity-100'
      : 'text-tertiary opacity-0 group-hover:opacity-70 group-focus-visible:opacity-70',
  )

  if (!isActive) return <ArrowUpDown aria-hidden="true" className={iconClass} />
  if (sort.direction === 'asc') return <ArrowUp aria-hidden="true" className={iconClass} />

  return <ArrowDown aria-hidden="true" className={iconClass} />
}

function enhanceHeaderCell(
  cell: ReactNode,
  colIndex: number,
  sort: SortState,
  disabled: boolean,
  onSort: (column: number) => void,
): ReactNode {
  let result: ReactNode = cell

  if (isValidElement(cell) && getElementTag(cell) === 'th') {
    const cellProps = cell.props as ElementWithNodeProps
    const label = extractNodeText(cellProps.children).trim()

    result = (
      <th
        key={cell.key ?? colIndex}
        scope="col"
        aria-sort={getAriaSort(sort, colIndex)}
        style={cellProps.style}
        className="border-b border-line-control px-2.5 py-1.5 text-left font-medium text-main"
      >
        <button
          type="button"
          disabled={disabled}
          aria-label={label ? t('Sort by {column}', { column: label }) : undefined}
          onClick={() => onSort(colIndex)}
          className={clsx(
            'group inline-flex w-full items-center gap-1 bg-transparent text-left font-medium text-main outline-none',
            'focus-visible:rounded focus-visible:ring-1 focus-visible:ring-line-focus',
            disabled ? 'cursor-default' : 'cursor-pointer',
          )}
        >
          <span className="min-w-0 flex-1">{cellProps.children}</span>
          {renderSortIcon(sort, colIndex)}
        </button>
      </th>
    )
  }

  return result
}

function enhanceThead(
  thead: ReactElement,
  sort: SortState,
  disabled: boolean,
  onSort: (column: number) => void,
): ReactElement {
  const theadProps = thead.props as ElementWithNodeProps
  const rows = Children.toArray(theadProps.children)
  const enhancedRows = rows.map((row, rowIndex): ReactNode => {
    let result: ReactNode = row

    if (isValidElement(row) && getElementTag(row) === 'tr' && rowIndex === rows.length - 1) {
      const rowProps = row.props as ElementWithNodeProps
      const cells = Children.toArray(rowProps.children).map((cell, colIndex) =>
        enhanceHeaderCell(cell, colIndex, sort, disabled, onSort),
      )

      result = cloneElement(row, undefined, cells)
    }

    return result
  })

  return cloneElement(thead, undefined, enhancedRows)
}

function sortTbody(tbody: ReactElement, sort: SortState): ReactElement {
  if (!sort) return tbody
  const tbodyProps = tbody.props as ElementWithNodeProps
  const rows = Children.toArray(tbodyProps.children)
  const trRows = rows.filter(
    (row): row is ReactElement => isValidElement(row) && getElementTag(row) === 'tr',
  )

  if (trRows.length <= 1 || trRows.length !== rows.length) return tbody

  const columnValues = trRows.map((row) => {
    const rowProps = row.props as ElementWithNodeProps
    const cells = Children.toArray(rowProps.children).filter(
      (cell): cell is ReactElement =>
        isValidElement(cell) && (getElementTag(cell) === 'td' || getElementTag(cell) === 'th'),
    )

    if (sort.column >= cells.length) return ''

    return extractNodeText((cells[sort.column].props as ElementWithNodeProps).children)
  })

  const order = sortedRowIndices(columnValues, sort.direction)
  const sortedRows = order.map((originalIndex) => {
    const row = trRows[originalIndex]

    return cloneElement(row, { key: row.key ?? originalIndex })
  })

  return cloneElement(tbody, undefined, sortedRows)
}

/** Clones table children to attach sortable headers and sort tbody rows. */
export function enhanceTableChildren(
  children: ReactNode,
  sort: SortState,
  isAnimating: boolean,
  onSort: (column: number) => void,
): ReactNode {
  return Children.map(children, (child): ReactNode => {
    let result: ReactNode = child

    if (isValidElement(child)) {
      const tag = getElementTag(child)

      if (tag === 'thead') result = enhanceThead(child, sort, isAnimating, onSort)
      else if (tag === 'tbody') result = sortTbody(child, isAnimating ? null : sort)
    }

    return result
  })
}

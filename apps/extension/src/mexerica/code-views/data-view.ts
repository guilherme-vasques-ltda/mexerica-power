import { asTable, isNested, sizeOf } from '../../../../../packages/code-detect/src/nodes'
import { t } from '../../shared/i18n'

import type { DataNode } from '../../../../../packages/code-detect/src/nodes'

const PART = 50
const LONG_TEXT = 1000
const OPEN_DEPTH = 2
const OPEN_SIZE = 20

/** What the person opened in one block, by place, since the panel draws it again on every change. */
export type ViewState = { open: Map<string, boolean>; shown: Map<string, number> }

export const newState = (): ViewState => ({ open: new Map(), shown: new Map() })

function el(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const out = document.createElement(tag)

  out.className = className
  out.append(...children)

  return out
}

function action(className: string, onClick: () => void, ...children: (Node | string)[]) {
  const out = el('button', className, ...children)

  out.setAttribute('type', 'button')
  out.addEventListener('click', onClick)

  return out
}

/** Draws an element again in its own place when what it shows changes. */
function drawn(tag: string, className: string, draw: (again: () => void) => (Node | string)[]) {
  const out = el(tag, className)
  const again = () => {
    out.replaceChildren(...draw(again))
  }

  again()

  return out
}

function more(state: ViewState, path: string, count: number, again: () => void): Node[] {
  const shown = state.shown.get(path) ?? PART

  if (shown >= count) return []

  return [
    action(
      'code-toggle',
      () => {
        state.shown.set(path, shown + 2 * PART)
        again()
      },
      t('showMore'),
    ),
  ]
}

function valueText(text: string, isBare: boolean, path: string, state: ViewState): Node {
  if (!text) return el('span', 'data-quiet', isBare ? '' : '""')

  return drawn('span', 'data-value', (again) => {
    const cut = text.length > LONG_TEXT * 1.5 && !state.open.get(path)

    if (!cut) return [text]

    return [
      `${text.slice(0, LONG_TEXT)}…`,
      action(
        'code-toggle',
        () => {
          state.open.set(path, true)
          again()
        },
        t('showMore'),
      ),
    ]
  })
}

/** Rows and columns, a part at a time, that scroll sideways when they do not fit. */
export function cellTable(
  columns: string[],
  count: number,
  cell: (row: number, column: number) => Node | string,
  path: string,
  state: ViewState,
): HTMLElement {
  return drawn('div', 'data-part', (again) => {
    const rows = Array.from({ length: Math.min(state.shown.get(path) ?? PART, count) }, (_, row) =>
      el('tr', '', ...columns.map((_name, column) => el('td', '', cell(row, column)))),
    )
    const head = el('tr', '', ...columns.map((name) => el('th', '', name)))
    const table = el('table', '', el('thead', '', head), el('tbody', '', ...rows))

    return [el('div', 'data-table', table), ...more(state, path, count, again)]
  })
}

/** A name with a value beside it, or with a group under it that opens and closes. */
function entry(name: string, node: DataNode, depth: number, path: string, state: ViewState): Node {
  const size = sizeOf(node)

  if (!isNested(node) || size === 0) {
    const value =
      node.kind === 'value'
        ? valueText(node.text, node.bare === true, path, state)
        : el('span', 'data-quiet', t('emptyValue'))

    return el('div', 'data-entry', ...(name ? [el('span', 'data-quiet', name)] : []), value)
  }

  return drawn('div', '', (again) => {
    const isOpen = state.open.get(path) ?? (depth < OPEN_DEPTH && size <= OPEN_SIZE)
    const head = action(
      'data-group',
      () => {
        state.open.set(path, !isOpen)
        again()
      },
      el('span', 'data-arrow', ''),
      el('span', 'data-name', name),
      el('span', 'data-quiet', t('itemsCount', { n: size })),
    )

    head.setAttribute('aria-expanded', String(isOpen))

    return isOpen ? [head, el('div', 'data-nest', dataTree(node, depth + 1, path, state))] : [head]
  })
}

/** Data as names and values. A list of similar items is a table. */
export function dataTree(node: DataNode, depth: number, path: string, state: ViewState): Node {
  if (node.kind === 'value') return valueText(node.text, node.bare === true, path, state)
  const table = node.kind === 'list' ? asTable(node.items) : null

  if (table)
    return cellTable(
      table.columns,
      table.rows.length,
      (row, column) => {
        const value = table.rows[row]?.[column]
        const at = `${path}/${row}/${column}`

        if (!value) return ''

        return value.kind === 'value'
          ? valueText(value.text, value.bare === true, at, state)
          : entry('', value, OPEN_DEPTH, at, state)
      },
      path,
      state,
    )

  return drawn('div', 'data-part', (again) => {
    const shown = state.shown.get(path) ?? PART
    const entries: [string, DataNode][] =
      node.kind === 'group'
        ? node.entries.slice(0, shown)
        : node.items.slice(0, shown).map((item, i) => [node.of ?? String(i + 1), item])

    return [
      ...entries.map(([name, value], i) => entry(name, value, depth, `${path}/${i}`, state)),
      ...more(state, path, sizeOf(node), again),
    ]
  })
}

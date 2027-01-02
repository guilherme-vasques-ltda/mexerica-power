import clsx from 'clsx'
import { CheckCircle2, Circle } from 'lucide-react'
import { Children, createContext, isValidElement, useContext } from 'react'

import { t } from '../../i18n'

import type { ReactElement, ReactNode } from 'react'

const NestedTaskListContext = createContext(false)

type ElementProps = {
  children?: ReactNode
  className?: string
  type?: string
  checked?: boolean
  defaultChecked?: boolean
  node?: {
    tagName?: string
    properties?: {
      type?: string
      checked?: boolean
      className?: string | string[]
    }
  }
}

function isCheckboxElement(node: ReactNode): { checked: boolean } | null {
  if (!isValidElement(node)) return null
  const props = node.props as ElementProps | undefined
  const isNativeInput = typeof node.type === 'string' && node.type.toLowerCase() === 'input'
  const isHastInput = props?.node?.tagName?.toLowerCase() === 'input'

  if (!isNativeInput && !isHastInput) return null
  const inputType = props?.type ?? props?.node?.properties?.type

  if (inputType !== 'checkbox') return null
  const checked = Boolean(
    props?.checked ?? props?.defaultChecked ?? props?.node?.properties?.checked,
  )

  return { checked }
}

function isTaskListItemNode(node: ReactNode): node is ReactElement<ElementProps> {
  if (!isValidElement(node)) return false
  const props = node.props as ElementProps | undefined

  if (props?.className?.includes('task-list-item')) return true
  const hastClass = props?.node?.properties?.className

  if (Array.isArray(hastClass)) return hastClass.includes('task-list-item')

  return typeof hastClass === 'string' && hastClass.includes('task-list-item')
}

function extractTaskItemState(children: ReactNode): {
  found: boolean
  checked: boolean
  labelChildren: ReactNode[]
  nestedLists: ReactNode[]
} {
  const flat = Children.toArray(children)
  let found = false
  let checked = false
  const labelChildren: ReactNode[] = []
  const nestedLists: ReactNode[] = []

  for (const child of flat) {
    if (!found) {
      const box = isCheckboxElement(child)

      if (box) {
        found = true
        checked = box.checked
        continue
      }
    }
    if (isValidElement(child)) {
      const props = child.props as ElementProps | undefined
      const tag =
        typeof child.type === 'string'
          ? child.type.toLowerCase()
          : (props?.node?.tagName?.toLowerCase() ?? '')

      if (tag === 'ul' || tag === 'ol') {
        nestedLists.push(child)
        continue
      }
    }
    if (found && labelChildren.length === 0 && typeof child === 'string') {
      const trimmed = child.replace(/^\s+/, '')

      if (trimmed.length > 0) labelChildren.push(trimmed)
      continue
    }
    labelChildren.push(child)
  }

  return { found, checked, labelChildren, nestedLists }
}

function countTaskItems(children: ReactNode): { done: number; total: number } {
  let done = 0
  let total = 0

  for (const child of Children.toArray(children)) {
    if (!isTaskListItemNode(child)) continue
    const state = extractTaskItemState(child.props.children)

    if (!state.found) continue
    total += 1
    if (state.checked) done += 1
    for (const nested of state.nestedLists) {
      if (isValidElement(nested)) {
        const sub = countTaskItems((nested.props as ElementProps).children)

        done += sub.done
        total += sub.total
      }
    }
  }

  return { done, total }
}

/** Read-only icon replacement for any standalone GFM checkbox input. */
export function TaskCheckbox({ checked }: { checked: boolean }) {
  return (
    <span className="inline-flex cursor-default items-center align-middle select-none">
      {checked ? (
        <CheckCircle2 aria-hidden="true" className="size-4 text-status-success" strokeWidth={2} />
      ) : (
        <Circle aria-hidden="true" className="size-4 text-tertiary" strokeWidth={1.75} />
      )}
      <span className="sr-only">{checked ? t('Done') : t('Pending')}</span>
    </span>
  )
}

/** Read-only checklist item with aligned status icon, subtle strikethrough, and SR state. */
export function TaskListItem({ children }: { children?: ReactNode }) {
  const { found, checked, labelChildren, nestedLists } = extractTaskItemState(children)

  if (!found) {
    return <li className="leading-[1.75]">{children}</li>
  }

  return (
    <li
      className="cursor-default list-none leading-[1.65]"
      data-task-done={checked ? 'true' : 'false'}
    >
      <div className="flex items-start gap-2">
        <span className="mt-[3px] inline-flex shrink-0 cursor-default items-center select-none">
          {checked ? (
            <CheckCircle2
              aria-hidden="true"
              className="size-4 text-status-success"
              strokeWidth={2}
            />
          ) : (
            <Circle aria-hidden="true" className="size-4 text-tertiary" strokeWidth={1.75} />
          )}
          <span className="sr-only">{checked ? t('Done') : t('Pending')}: </span>
        </span>
        <span
          className={clsx(
            'min-w-0 flex-1',
            checked ? 'text-tertiary line-through decoration-tertiary/60' : 'text-main',
          )}
        >
          {labelChildren}
        </span>
      </div>
      {nestedLists.length > 0 && <div className="mt-1.5 pl-6">{nestedLists}</div>}
    </li>
  )
}

/** Read-only GFM checklist container with a subtle progress counter when 3+ items exist. */
export function TaskList({ children }: { children?: ReactNode }) {
  const isNested = useContext(NestedTaskListContext)
  const { done, total } = isNested ? { done: 0, total: 0 } : countTaskItems(children)
  const showProgress = !isNested && total >= 3
  const pct = total > 0 ? Math.round((done / total) * 100) : 0

  return (
    <NestedTaskListContext.Provider value={true}>
      <div
        className={clsx(
          'cursor-default',
          isNested
            ? 'my-0'
            : 'my-3 rounded-lg border border-line-control/70 bg-surface-sunken/30 px-3 py-2.5',
        )}
      >
        {showProgress && (
          <div className="mb-2 flex items-center gap-2 text-[12px] text-tertiary">
            <span className="font-medium tabular-nums">
              {t('{done} of {total}', { done, total })}
            </span>
            <div
              aria-hidden="true"
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted"
            >
              <div
                className="h-full rounded-full bg-status-success transition-all"
                style={{ width: `${String(pct)}%` }}
              />
            </div>
          </div>
        )}
        <ul className="m-0 list-none space-y-1.5 p-0">{children}</ul>
      </div>
    </NestedTaskListContext.Provider>
  )
}

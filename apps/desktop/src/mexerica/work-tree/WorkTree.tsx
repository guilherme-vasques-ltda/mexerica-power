import { clsx } from 'clsx'
import { useId, useLayoutEffect, useRef, useState } from 'react'

import { focusRingClass } from '../../components/agent/summary/ChatSummaryRows'
import { t } from '../../i18n'

import { asksViewer } from './tree'
import { useMinute } from './useMinute'
import { WorkTreeRow } from './WorkTreeRow'

import type { WorkTreeActions } from './actions'
import type { WorkTreeView } from './memory'
import type { WorkRow } from './tree'
import type { FocusEvent, KeyboardEvent } from 'react'

/** Rows drawn at first, and how many each "Show more" adds. */
export const PREVIEW_ROWS = 10
export const MORE_ROWS = 100

export function WorkTree({
  rows: all,
  label = t('Sub-tasks'),
  selectedId,
  actions,
  view,
  settled,
  whole = false,
  onChange,
  onOpen,
}: {
  rows: WorkRow[]
  /** What the tree holds, for a screen reader. */
  label?: string
  /** The work whose conversation is open beside the tree. */
  selectedId?: string
  /** Absent where the tree only shows. */
  actions?: WorkTreeActions
  view: WorkTreeView
  /** The whole list is read, so a saved position can be put back. */
  settled: boolean
  /** Every row, filling the height it is given, where the tree is the screen itself. */
  whole?: boolean
  onChange: (patch: Partial<WorkTreeView>) => void
  onOpen: (sessionId: string) => void
}) {
  const id = useId()
  const now = useMinute()
  const scroller = useRef<HTMLDivElement>(null)
  const restored = useRef(false)
  const [focused, setFocused] = useState<string>()
  // The row the tree's focus is on, to find it again when the rows change under it.
  const held = useRef<{ id: string; parentId?: string; index: number }>(undefined)
  const rows = whole ? all : all.slice(0, PREVIEW_ROWS + view.extra)
  const hidden = all.length - rows.length
  const current = rows.some((row) => row.conversation.sessionId === focused)
    ? focused
    : rows[0]?.conversation.sessionId

  const focusRow = (index: number) =>
    scroller.current?.querySelectorAll<HTMLElement>('[role="treeitem"]')[index]?.focus()

  useLayoutEffect(() => {
    if (restored.current || !settled || rows.length === 0 || !scroller.current) return
    restored.current = true
    scroller.current.scrollTop = view.scrollTop
  }, [rows.length, settled, view.scrollTop])

  useLayoutEffect(() => {
    const last = held.current
    const tree = scroller.current

    if (!last || !tree || rows.length === 0 || tree.contains(document.activeElement)) return
    const at = (id: string | undefined) =>
      rows.findIndex((row) => row.conversation.sessionId === id)
    let index = at(last.id)

    if (index < 0) index = at(last.parentId)
    focusRow(index < 0 ? Math.min(last.index, rows.length - 1) : index)
  })

  const toggle = ({ conversation, expanded: open }: WorkRow) => {
    const collapsed = new Set(view.collapsed)
    const expanded = new Set(view.expanded)
    const [from, to] = open ? [expanded, collapsed] : [collapsed, expanded]

    from.delete(conversation.sessionId)
    to.add(conversation.sessionId)
    onChange({ collapsed, expanded })
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const index = rows.findIndex((row) => row.conversation.sessionId === current)
    const row = rows[index]

    if (!row || (event.target as HTMLElement).getAttribute('role') !== 'treeitem') return
    const rtl = document.documentElement.dir === 'rtl'
    const { sessionId } = row.conversation

    if (event.key === 'ArrowDown') focusRow(index + 1)
    else if (event.key === 'ArrowUp') focusRow(index - 1)
    else if (event.key === 'Home') focusRow(0)
    else if (event.key === 'End') focusRow(rows.length - 1)
    else if (event.key === 'Enter') {
      if (row.finished) toggle(row)
      else onOpen(sessionId)
    } else if (event.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) {
      if (row.hasChildren && !row.expanded) toggle(row)
      else if (row.expanded) focusRow(index + 1)
    } else if (event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) {
      if (row.expanded) toggle(row)
      else focusRow(rows.findIndex((other) => other.conversation.sessionId === row.parentId))
    } else return
    event.preventDefault()
  }

  // A row React removes also blurs; only one that stays means the person left the tree.
  function onBlur(event: FocusEvent) {
    const left = event.target

    queueMicrotask(() => {
      if (left.isConnected && !scroller.current?.contains(document.activeElement))
        held.current = undefined
    })
  }

  const waitingCut = all
    .slice(rows.length)
    .some((row) => row.state === 'waiting' || (!row.expanded && asksViewer(row)))
  let more =
    hidden === 1 ? t('Show 1 more') : t('Show {count} more', { count: Math.min(hidden, MORE_ROWS) })

  if (hidden === 0) more = t('Show less')

  return (
    <>
      <div
        ref={scroller}
        id={id}
        role="tree"
        aria-label={label}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        onScroll={(event) => onChange({ scrollTop: event.currentTarget.scrollTop })}
        className={clsx(
          'scrollbar-thin flex flex-col gap-0.5 overflow-y-auto',
          whole ? 'min-h-0 flex-1 px-2 pb-3 pt-2' : '-mx-1 max-h-80 px-1',
        )}
      >
        {rows.map((row, index) => (
          <WorkTreeRow
            key={row.conversation.sessionId}
            row={row}
            tabbable={row.conversation.sessionId === current}
            selected={row.conversation.sessionId === selectedId}
            now={now}
            actions={actions}
            onOpen={() => onOpen(row.conversation.sessionId)}
            onToggle={() => toggle(row)}
            onFocus={() => {
              const id = row.conversation.sessionId

              held.current = { id, parentId: row.parentId, index }
              setFocused(id)
            }}
          />
        ))}
      </div>
      {!whole && all.length > PREVIEW_ROWS && (
        <button
          type="button"
          aria-controls={id}
          aria-expanded={view.extra > 0}
          className={`mt-1 self-start rounded-md px-1.5 py-1 text-xs text-secondary hover:bg-state-hover ${focusRingClass}`}
          onClick={() => onChange({ extra: hidden > 0 ? view.extra + MORE_ROWS : 0 })}
        >
          {more}
          {waitingCut && <span className="text-warning"> · {t('Waiting for you')}</span>}
        </button>
      )}
    </>
  )
}

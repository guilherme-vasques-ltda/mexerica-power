import { useId, useLayoutEffect, useRef, useState } from 'react'

import { focusRingClass } from '../../components/agent/summary/ChatSummaryRows'
import { t } from '../../i18n'

import { WorkTreeRow } from './WorkTreeRow'

import type { WorkTreeView } from './memory'
import type { WorkRow } from './tree'
import type { KeyboardEvent } from 'react'

/** Rows drawn at first, and how many each "Show more" adds. */
export const PREVIEW_ROWS = 10
export const MORE_ROWS = 100

export function WorkTree({
  rows: all,
  view,
  settled,
  onChange,
  onOpen,
}: {
  rows: WorkRow[]
  view: WorkTreeView
  /** The whole list is read, so a saved position can be put back. */
  settled: boolean
  onChange: (patch: Partial<WorkTreeView>) => void
  onOpen: (sessionId: string) => void
}) {
  const id = useId()
  const scroller = useRef<HTMLDivElement>(null)
  const restored = useRef(false)
  const [focused, setFocused] = useState<string>()
  const rows = all.slice(0, PREVIEW_ROWS + view.extra)
  const hidden = all.length - rows.length
  const current = rows.some((row) => row.conversation.sessionId === focused)
    ? focused
    : rows[0]?.conversation.sessionId

  useLayoutEffect(() => {
    if (restored.current || !settled || rows.length === 0 || !scroller.current) return
    restored.current = true
    scroller.current.scrollTop = view.scrollTop
  }, [rows.length, settled, view.scrollTop])

  const toggle = (sessionId: string) => {
    const collapsed = new Set(view.collapsed)

    if (!collapsed.delete(sessionId)) collapsed.add(sessionId)
    onChange({ collapsed })
  }

  const focusRow = (index: number) =>
    scroller.current?.querySelectorAll<HTMLElement>('[role="treeitem"]')[index]?.focus()

  function onKeyDown(event: KeyboardEvent) {
    const index = rows.findIndex((row) => row.conversation.sessionId === current)
    const row = rows[index]

    if (!row || (event.target as HTMLElement).getAttribute('role') !== 'treeitem') return
    const rtl = document.documentElement.dir === 'rtl'
    const { sessionId } = row.conversation

    if (event.key === 'ArrowDown') focusRow(index + 1)
    else if (event.key === 'ArrowUp') focusRow(index - 1)
    else if (event.key === 'Home') focusRow(0)
    else if (event.key === 'End') focusRow(rows.length - 1)
    else if (event.key === 'Enter') onOpen(sessionId)
    else if (event.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) {
      if (row.hasChildren && !row.expanded) toggle(sessionId)
      else if (row.expanded) focusRow(index + 1)
    } else if (event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) {
      if (row.expanded) toggle(sessionId)
      else focusRow(rows.findIndex((other) => other.conversation.sessionId === row.parentId))
    } else return
    event.preventDefault()
  }

  return (
    <>
      <div
        ref={scroller}
        id={id}
        role="tree"
        aria-label={t('Sub-tasks')}
        onKeyDown={onKeyDown}
        onScroll={(event) => onChange({ scrollTop: event.currentTarget.scrollTop })}
        className="scrollbar-thin -mx-1 flex max-h-80 flex-col gap-0.5 overflow-y-auto px-1"
      >
        {rows.map((row) => (
          <WorkTreeRow
            key={row.conversation.sessionId}
            row={row}
            tabbable={row.conversation.sessionId === current}
            onOpen={() => onOpen(row.conversation.sessionId)}
            onToggle={() => toggle(row.conversation.sessionId)}
            onFocus={() => setFocused(row.conversation.sessionId)}
          />
        ))}
      </div>
      {all.length > PREVIEW_ROWS && (
        <button
          type="button"
          aria-controls={id}
          aria-expanded={view.extra > 0}
          className={`mt-1 self-start rounded-md px-1.5 py-1 text-xs text-secondary hover:bg-state-hover ${focusRingClass}`}
          onClick={() => onChange({ extra: hidden > 0 ? view.extra + MORE_ROWS : 0 })}
        >
          {hidden === 0
            ? t('Show less')
            : hidden === 1
              ? t('Show 1 more')
              : t('Show {count} more', { count: Math.min(hidden, MORE_ROWS) })}
        </button>
      )}
    </>
  )
}

// The book's index as a tree: chapters, the pages inside them and the team's notes.
import { ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'

import { ancestorsOf, childrenOf, readingOrder } from './book'

import type { WikiPage } from '../../../../shared/mexerica/project-wiki.ts'
import type { KeyboardEvent } from 'react'

export type TreeView = 'home' | 'page' | 'notes' | 'map' | 'changes'

const INDENT = [8, 28, 42]

type Row = {
  key: string
  kind: 'home' | 'page' | 'notes'
  page?: WikiPage
  level: number
  label: string
  number?: number
  hasChildren: boolean
  expanded: boolean
  parentKey?: string
  wait: boolean
}
export function WikiTree({
  pages,
  view,
  currentPageId,
  notesCount = 0,
  writingFrom,
  onOpenPage,
  onOpenHome,
  onOpenNotes,
}: {
  pages: WikiPage[]
  view: TreeView
  currentPageId?: string
  notesCount?: number
  /** While the first writing runs, pages from this position on are still waiting. */
  writingFrom?: number
  onOpenPage: (pageId: string) => void
  onOpenHome: () => void
  onOpenNotes: () => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const [focused, setFocused] = useState<string>()
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const currentKey = view === 'page' && currentPageId ? currentPageId : undefined
  const ancestors = useMemo(
    () => new Set(ancestorsOf(pages, currentKey).map((p) => p.id)),
    [pages, currentKey],
  )
  const flat = useMemo(() => readingOrder(pages), [pages])
  const waiting = useMemo(() => {
    const set = new Set<string>()

    if (writingFrom !== undefined)
      flat.forEach((entry, index) => {
        if (index >= writingFrom) set.add(entry.page.id)
      })

    return set
  }, [flat, writingFrom])

  const rows = useMemo(() => {
    const out: Row[] = []
    const expandedOf = (page: WikiPage) =>
      toggled[page.id] ?? (ancestors.has(page.id) || page.id === currentKey)
    const walk = (parentId: string | null, level: number, parentKey?: string) => {
      childrenOf(pages, parentId).forEach((page) => {
        const children = childrenOf(pages, page.id)
        const expanded = expandedOf(page)

        out.push({
          key: page.id,
          kind: 'page',
          page,
          level,
          label: page.title,
          number: level === 0 ? childrenOf(pages, null).indexOf(page) + 1 : undefined,
          hasChildren: children.length > 0,
          expanded,
          parentKey,
          wait: waiting.has(page.id),
        })
        if (children.length && expanded) walk(page.id, level + 1, page.id)
      })
    }

    if (writingFrom === undefined) {
      out.push({
        key: '__home',
        kind: 'home',
        level: 0,
        label: t('Start|wiki-index'),
        hasChildren: false,
        expanded: false,
        wait: false,
      })
    }
    walk(null, 0, '__home')
    if (writingFrom === undefined && notesCount > 0) {
      out.push({
        key: '__notes',
        kind: 'notes',
        level: 0,
        label: t('Decisions and notes'),
        hasChildren: false,
        expanded: false,
        wait: false,
      })
    }

    return out
  }, [pages, currentKey, ancestors, toggled, waiting, writingFrom, notesCount])

  const currentRowKey =
    view === 'page' && currentPageId
      ? currentPageId
      : view === 'home'
        ? '__home'
        : view === 'notes'
          ? '__notes'
          : undefined
  const tabbable = rows.some((row) => row.key === focused)
    ? focused
    : rows.some((row) => row.key === currentRowKey)
      ? currentRowKey
      : rows[0]?.key

  useEffect(() => {
    const active = scroller.current?.querySelector<HTMLElement>('[aria-current="page"]')

    active?.scrollIntoView?.({ block: 'nearest' })
  }, [currentRowKey])

  const toggle = (pageId: string, row: Row) => {
    setToggled((current) => ({ ...current, [pageId]: !row.expanded }))
  }

  function focusRow(index: number) {
    scroller.current?.querySelectorAll<HTMLElement>('[role="treeitem"]')[index]?.focus()
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const target = (event.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]')

    if (!target) return
    const key = target.dataset.wikiRow
    const index = rows.findIndex((row) => row.key === key)
    const row = rows[index]

    if (!row) return
    const rtl = document.documentElement.dir === 'rtl'
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight'
    const back = rtl ? 'ArrowRight' : 'ArrowLeft'
    const open = () => {
      if (row.wait) return
      if (row.kind === 'home') onOpenHome()
      else if (row.kind === 'notes') onOpenNotes()
      else if (row.page) onOpenPage(row.page.id)
    }

    if (event.key === 'ArrowDown') focusRow(index + 1)
    else if (event.key === 'ArrowUp') focusRow(index - 1)
    else if (event.key === 'Home') focusRow(0)
    else if (event.key === 'End') focusRow(rows.length - 1)
    else if (event.key === 'Enter') open()
    else if (event.key === forward && row.kind === 'page' && row.page) {
      if (row.hasChildren && !row.expanded) toggle(row.page.id, row)
      else if (row.expanded && rows[index + 1]?.parentKey === row.key) focusRow(index + 1)
    } else if (event.key === back && row.kind === 'page' && row.page) {
      if (row.expanded && row.hasChildren) toggle(row.page.id, row)
      else {
        const parent = rows.findIndex((other) => other.key === row.parentKey)

        if (parent >= 0) focusRow(parent)
      }
    } else return
    event.preventDefault()
  }

  const open = (row: Row) => {
    if (row.wait) return
    if (row.kind === 'home') onOpenHome()
    else if (row.kind === 'notes') onOpenNotes()
    else if (row.page) onOpenPage(row.page.id)
  }

  const renderRow = (row: Row) => {
    const active = row.key === currentRowKey
    const chapter = row.level === 0 && row.kind !== 'notes'
    const tone = row.wait
      ? 'cursor-default text-tertiary'
      : active || chapter
        ? 'font-semibold text-primary'
        : 'text-secondary'

    return (
      <li key={row.key} role="none">
        <div
          className={`group relative flex min-h-[30px] items-center rounded-lg ${
            active ? 'bg-state-selected hover:bg-state-selected' : 'hover:bg-state-hover'
          }`}
        >
          <button
            type="button"
            role="treeitem"
            aria-level={row.level + 1}
            aria-current={active ? 'page' : undefined}
            aria-expanded={row.hasChildren ? row.expanded : undefined}
            aria-disabled={row.wait || undefined}
            data-wiki-row={row.key}
            tabIndex={row.key === tabbable ? 0 : -1}
            onFocus={() => setFocused(row.key)}
            onClick={() => {
              setFocused(row.key)
              open(row)
            }}
            className={`flex min-h-[30px] min-w-0 flex-1 items-center gap-2 rounded-lg py-[5px] pe-1 text-start text-[13px] leading-[1.4] outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus ${tone}`}
            style={{
              paddingInlineStart: row.kind === 'notes' ? 12 : INDENT[Math.min(row.level, 2)],
            }}
          >
            {row.number !== undefined && (
              <span className="w-3 shrink-0 font-medium tabular-nums text-tertiary">
                {row.number}
              </span>
            )}
            <span className="min-w-0">{row.label}</span>
          </button>
          {row.kind === 'page' && row.hasChildren && row.page && (
            <IconButton
              label={
                row.expanded
                  ? t('Close {title}', { title: row.label })
                  : t('Open {title}', { title: row.label })
              }
              aria-expanded={row.expanded}
              tabIndex={-1}
              size="md"
              className="[&_svg]:size-3.5"
              icon={
                <ChevronRight
                  aria-hidden
                  className={
                    row.expanded
                      ? 'rotate-90 transition-transform duration-150 motion-reduce:transition-none'
                      : 'transition-transform duration-150 rtl:rotate-180 motion-reduce:transition-none'
                  }
                />
              }
              onClick={(event) => {
                event.stopPropagation()
                toggle(row.page!.id, row)
                const item =
                  event.currentTarget.parentElement?.querySelector<HTMLElement>('[role="treeitem"]')

                item?.focus()
              }}
            />
          )}
        </div>
      </li>
    )
  }

  const chapterRows = rows.filter((row) => row.kind === 'page')
  const homeRow = rows.find((row) => row.kind === 'home')
  const notesRow = rows.find((row) => row.kind === 'notes')

  return (
    <div
      ref={scroller}
      role="tree"
      aria-label={t('Wiki index')}
      onKeyDown={onKeyDown}
      className="scrollbar-thin min-h-0 overflow-y-auto pe-[18px] pb-4"
    >
      <ul role="none">
        {homeRow && renderRow(homeRow)}
        {chapterRows.map((row) => renderRow(row))}
      </ul>
      {notesRow && (
        <>
          <p
            role="presentation"
            className="px-2 ps-3 pt-5 pb-1 text-[12px] font-medium text-tertiary"
          >
            {t('Written by the team')}
          </p>
          <ul role="none">{renderRow(notesRow)}</ul>
        </>
      )}
    </div>
  )
}

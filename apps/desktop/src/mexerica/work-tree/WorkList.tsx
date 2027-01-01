import { clsx } from 'clsx'
import { ChevronsDownUp, ChevronsUpDown, Search, X } from 'lucide-react'
import { useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'

import { focusRingClass } from '../../components/agent/summary/ChatSummaryRows'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { plain } from '../projects/project-search'

import { above, gatherFinished, quietFolds } from './folds'
import { readWorkTreeView, writeWorkTreeView } from './memory'
import { rowsOf } from './tree'
import { useWorkTreeActions } from './useWorkTreeActions'
import { WorkTree } from './WorkTree'

import type { WorkTreeScope, WorkTreeView } from './memory'
import type { WorkNode, WorkSubject } from './tree'
import type { Ref } from 'react'

/** From here on the list is long enough to be searched and filtered. */
const LONG = 10

const FILTERS = {
  waiting: { tone: 'text-status-attention', label: () => t('Waiting for you') },
  failed: { tone: 'text-status-danger', label: () => t('Failed') },
  running: { tone: 'text-main', label: () => t('Running') },
}

type Status = keyof typeof FILTERS

const STATUSES = Object.keys(FILTERS) as Status[]

/** Lets the screen around the list take the person to one of its rows. */
export type WorkListHandle = { show: (sessionId: string) => void }

/**
 * All the work of one place as a tree: folded down to what asks for the person or failed, with what
 * is done kept behind a count, and search and filters once it is long.
 */
export function WorkList({
  nodes,
  label,
  scope,
  settled = true,
  selectedId,
  onOpen,
  handle,
}: {
  /** Parents before children, siblings as they are to be read (`byImportance`). */
  nodes: readonly WorkNode<WorkSubject>[]
  label: string
  /** Where the folds are remembered: `workId` names the place. */
  scope: WorkTreeScope
  settled?: boolean
  selectedId?: string
  /** The person opened this work: the screen decides where it shows. */
  onOpen: (sessionId: string) => void
  handle?: Ref<WorkListHandle>
}) {
  const [view, setView] = useState(() => readWorkTreeView(scope))
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Status | 'all'>('all')
  const input = useRef<HTMLInputElement>(null)
  const change = (patch: Partial<WorkTreeView>) => {
    const next = { ...view, ...patch }

    writeWorkTreeView(scope, next)
    setView(next)
  }
  const quiet = gatherFinished(nodes)
  // The way to the open work shows it, until the person folds it.
  const expanded = new Set([...(view.expanded ?? []), ...above(quiet, selectedId)])
  const open = (sessionId: string) => {
    change({ expanded })
    onOpen(sessionId)
  }
  const actions = useWorkTreeActions({
    teamId: scope.teamId,
    nodes,
    onOpen: open,
    onActed: (sessionId) =>
      change({ expanded: new Set([...expanded, ...above(nodes, sessionId)]) }),
  })
  const count = (status: Status) => nodes.filter(({ state }) => state === status).length
  const present = STATUSES.filter((status) => count(status) > 0)
  const long = nodes.length > LONG
  // The last one of a status may leave while it is the filter: everything shows again.
  const only = long && present.some((status) => status === filter) ? filter : 'all'
  const words = long ? plain(search).split(/\s+/u).filter(Boolean) : []
  const looking = only !== 'all' || words.length > 0
  const matches = ({ conversation, state, face }: WorkNode<WorkSubject>) => {
    const text = plain(
      [conversation.title, conversation.firstMessage, face?.name].filter(Boolean).join(' '),
    )

    return (only === 'all' || state === only) && words.every((word) => text.includes(word))
  }
  const folded = looking
    ? new Set<string>()
    : quietFolds(quiet, { collapsed: view.collapsed, expanded })
  const rows = rowsOf(looking ? nodes : quiet, looking ? matches : () => true, folded)
  const branches = nodes.filter(
    ({ inside, ends }) => inside !== undefined || (ends?.length ?? 0) > 1,
  )
  const anyOpen = rows.some((row) => row.expanded)
  const list = useRef<HTMLDivElement>(null)
  const sought = useRef<string>(undefined)
  const show = (sessionId: string) => {
    const collapsed = new Set(view.collapsed)

    collapsed.delete(sessionId)
    sought.current = sessionId
    setSearch('')
    setFilter('all')
    change({ collapsed, expanded: new Set([...expanded, ...above(quiet, sessionId), sessionId]) })
  }
  const latest = useRef(show)

  useLayoutEffect(() => {
    latest.current = show
    // Its row is there only once the branches above it are open.
    const row = [...(list.current?.querySelectorAll<HTMLElement>('[data-work]') ?? [])].find(
      ({ dataset }) => dataset.work === sought.current,
    )

    if (!row) return
    sought.current = undefined
    row.focus()
  })
  useImperativeHandle(handle, () => ({ show: (sessionId) => latest.current(sessionId) }), [])

  const clear = () => {
    setSearch('')
    setFilter('all')
    input.current?.focus()
  }

  return (
    <div ref={list} className="flex min-h-0 flex-1 flex-col">
      {long && (
        <div className="flex-none px-3 pb-2 pt-3">
          <div className="flex items-center gap-1.5">
            <InputGroup
              render={<label />}
              className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-main bg-surface pe-1 ps-2.5 text-tertiary"
            >
              <Search aria-hidden className="size-3.5 shrink-0" />
              <InputGroupInput
                ref={input}
                type="search"
                className="h-full text-[12.5px] text-main placeholder:text-tertiary [&::-webkit-search-cancel-button]:hidden"
                value={search}
                placeholder={t('Search')}
                aria-label={t('Search tasks')}
                onChange={(event) => setSearch(event.target.value)}
              />
              {search && (
                <IconButton
                  size="sm"
                  icon={<X />}
                  label={t('Clear search')}
                  onClick={() => {
                    setSearch('')
                    input.current?.focus()
                  }}
                />
              )}
            </InputGroup>
            {!looking && (
              <IconButton
                icon={anyOpen ? <ChevronsDownUp /> : <ChevronsUpDown />}
                label={anyOpen ? t('Collapse all') : t('Expand all')}
                onClick={() => {
                  const ids = new Set(branches.map(({ conversation }) => conversation.sessionId))

                  change(
                    anyOpen
                      ? { collapsed: ids, expanded: new Set() }
                      : { collapsed: new Set(), expanded: ids },
                  )
                }}
              />
            )}
          </div>
          {present.length > 0 && (
            <div role="group" aria-label={t('Filter')} className="flex flex-wrap gap-1.5 pt-2">
              {present.map((status) => (
                <button
                  key={status}
                  type="button"
                  aria-pressed={only === status}
                  onClick={() => setFilter(only === status ? 'all' : status)}
                  className={clsx(
                    'min-h-7 rounded-full border px-2.5 text-[12.5px] tabular-nums hover:bg-state-hover',
                    only === status ? 'border-line-brand bg-state-selected' : 'border-line-control',
                    FILTERS[status].tone,
                    focusRingClass,
                  )}
                >
                  {FILTERS[status].label()} {count(status)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {rows.length > 0 ? (
        <WorkTree
          rows={rows}
          label={label}
          selectedId={selectedId}
          actions={actions}
          view={{ ...view, expanded }}
          settled={settled}
          whole
          onChange={change}
          onOpen={open}
        />
      ) : (
        looking && (
          <div className="flex flex-col items-center gap-2 p-6 text-center text-[13px] text-secondary">
            <p>{t('No results')}</p>
            <Button size="sm" variant="ghost" onClick={clear}>
              {t('Clear filters')}
            </Button>
          </div>
        )
      )}
    </div>
  )
}

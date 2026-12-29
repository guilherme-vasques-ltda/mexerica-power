// The project's Trabalhos beside its Bot's chat (MEP-1974).
import { ChevronRight, LayoutList, Search, X } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { TaskLifecycleMenu } from '../../conversation-lifecycle/TaskLifecycleActions'
import { sinceLabel } from '../model'

import { useWorkListPosition } from './useWorkListPosition'
import { groupWork, WORK_GROUPS, workGroupLabel, workReason } from './work'

import type { AreaTask } from '../model'
import type { WorkGroup } from './work'
import type { ReactNode } from 'react'

export function WorkPanel({
  teamId,
  projectId,
  visible,
  settled,
  tasks,
  openId,
  now,
  onOpen,
  onGroups,
  actions,
}: {
  teamId: string
  projectId: string
  visible: boolean
  settled: boolean
  tasks: AreaTask[]
  /** The Trabalho whose chat is open beside the list. */
  openId?: string
  now: number
  onOpen: (task: AreaTask) => void
  onGroups: () => void
  actions?: ReactNode
}) {
  const [search, setSearch] = useState('')
  const view = useRef<HTMLDivElement>(null)
  const { saved, write, capture, interrupt } = useWorkListPosition(
    view,
    teamId,
    projectId,
    visible,
    settled,
    Boolean(search.trim()),
  )
  const [only, setOnly] = useState<WorkGroup | 'all'>(saved?.only ?? 'all')
  const [showReady, setShowReady] = useState(saved?.readyOpen ?? false)
  const changeFilter = (next: WorkGroup | 'all') => {
    setOnly(next)
    write({ only: next })
  }
  // What is done opens by itself around the Trabalho in the chat, unless folded over that one.
  const [foldedOver, setFoldedOver] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const groups = groupWork(tasks, search, only)
  const looking = Boolean(search.trim()) || only !== 'all'
  const clearSearch = () => {
    setSearch('')
    input.current?.focus()
  }

  return (
    <div
      className="contents"
      onPointerDownCapture={interrupt}
      onWheelCapture={interrupt}
      onKeyDownCapture={interrupt}
    >
      <div className="project-home-tools">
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
            <IconButton size="sm" icon={<X />} label={t('Clear search')} onClick={clearSearch} />
          )}
        </InputGroup>
        <AppSelect
          size="sm"
          ariaLabel={t('Filter')}
          value={only}
          onValueChange={(value) => changeFilter(value as WorkGroup | 'all')}
          options={[
            { value: 'all', label: t('All') },
            ...WORK_GROUPS.map((group) => ({ value: group, label: workGroupLabel(group) })),
          ]}
        />
      </div>
      <div ref={view} className="project-home-scroll" onScroll={capture}>
        {groups.map(({ group, items }) => {
          // What is done stays folded until the person looks for it.
          const around =
            openId !== undefined &&
            foldedOver !== openId &&
            items.some((task) => task.sessionId === openId)
          const folded = group === 'ready' && !showReady && !looking && !around

          return (
            <section key={group} className="project-work-group" data-state={stateOf(group)}>
              <h3>
                {group === 'ready' && !looking ? (
                  <button
                    type="button"
                    aria-expanded={!folded}
                    onClick={() => {
                      setShowReady(folded)
                      write({ readyOpen: folded })
                      setFoldedOver(folded ? undefined : openId)
                    }}
                  >
                    <ChevronRight
                      aria-hidden
                      className="size-3.5 rtl:rotate-180"
                      data-open={!folded}
                    />
                    {workGroupLabel(group)}
                  </button>
                ) : (
                  workGroupLabel(group)
                )}
                <span>{items.length}</span>
              </h3>
              {!folded && (
                <ul>
                  {items.map((task) => (
                    <li
                      key={task.ref}
                      data-work-ref={task.ref}
                      data-open={task.sessionId === openId && Boolean(openId)}
                    >
                      <button
                        type="button"
                        aria-current={openId && task.sessionId === openId ? 'true' : undefined}
                        onClick={() => onOpen(task)}
                      >
                        <strong>{task.title || t('Untitled task')}</strong>
                        <span>
                          {[workReason(task), task.who, sinceLabel(task.lastActivityAt, now)]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </button>
                      {task.sessionId && task.lifecycle && (
                        <TaskLifecycleMenu
                          teamId={teamId}
                          sessionId={task.sessionId}
                          lifecycle={task.lifecycle}
                          canArchive={task.canArchive}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )
        })}
        {groups.length === 0 && (
          <div className="project-home-empty">
            <p>
              {looking ? t('No results') : t('Ask the Bot in the chat, and its work shows here.')}
            </p>
            {looking && (
              <div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setOnly('all')
                    clearSearch()
                  }}
                >
                  {t('Clear filters')}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
      <footer className="project-home-foot">
        <Button size="sm" variant="ghost" onClick={onGroups}>
          <LayoutList aria-hidden className="size-3.5" />
          {t('Groups')}
        </Button>
        {actions}
      </footer>
    </div>
  )
}

/** The color a group shares with the task states of the area; what waits for a check is its own. */
const stateOf = (group: WorkGroup) =>
  ({
    waiting: 'waiting',
    failed: 'failed',
    working: 'working',
    review: 'waiting',
    stopped: 'stopped',
    ready: 'done',
  })[group]

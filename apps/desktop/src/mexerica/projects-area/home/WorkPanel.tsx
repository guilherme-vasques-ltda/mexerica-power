// The project's Trabalhos beside its Bot's chat (MEP-1974).
import { ChevronRight, LayoutList, Search } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { TaskLifecycleMenu } from '../../conversation-lifecycle/TaskLifecycleActions'
import { sinceLabel } from '../model'

import { groupWork, WORK_GROUPS, workGroupLabel, workReason } from './work'

import type { AreaTask } from '../model'
import type { WorkGroup } from './work'
import type { ReactNode } from 'react'

export function WorkPanel({
  teamId,
  tasks,
  openId,
  now,
  onOpen,
  onGroups,
  actions,
}: {
  teamId: string
  tasks: AreaTask[]
  /** The Trabalho whose chat is open beside the list. */
  openId?: string
  now: number
  onOpen: (task: AreaTask) => void
  onGroups: () => void
  actions?: ReactNode
}) {
  const [search, setSearch] = useState('')
  const [only, setOnly] = useState<WorkGroup | 'all'>('all')
  const [showReady, setShowReady] = useState(false)
  const groups = groupWork(tasks, search, only)
  const looking = Boolean(search.trim()) || only !== 'all'

  return (
    <>
      <div className="project-home-tools">
        <label className="relative block min-w-0 flex-1">
          <span className="sr-only">{t('Search tasks')}</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-tertiary"
          />
          <input
            type="search"
            className={`${fieldClass} h-8 pe-3 ps-8`}
            value={search}
            placeholder={t('Search')}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <AppSelect
          size="sm"
          ariaLabel={t('Filter')}
          value={only}
          onValueChange={(value) => setOnly(value as WorkGroup | 'all')}
          options={[
            { value: 'all', label: t('All') },
            ...WORK_GROUPS.map((group) => ({ value: group, label: workGroupLabel(group) })),
          ]}
        />
      </div>
      <div className="project-home-scroll">
        {groups.map(({ group, items }) => {
          // What is done stays folded until the person looks for it.
          const folded = group === 'ready' && !showReady && !looking

          return (
            <section key={group} className="project-work-group" data-state={stateOf(group)}>
              <h3>
                {group === 'ready' && !looking ? (
                  <button
                    type="button"
                    aria-expanded={!folded}
                    onClick={() => setShowReady(!showReady)}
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
                    <li key={task.ref} data-open={task.sessionId === openId && Boolean(openId)}>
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
                    setSearch('')
                    setOnly('all')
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
    </>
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

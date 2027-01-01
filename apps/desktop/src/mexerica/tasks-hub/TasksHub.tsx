import { useRef } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'
import { taskScope, usePersonalTasksEnabled } from '../personal-tasks/client'
import { PERSONAL_TASKS_PAGE } from '../personal-tasks/contract'
import { PersonalTasksPage } from '../personal-tasks/PersonalTasksPage'
import { SHARED_TASKS_PAGE } from '../shared-tasks/contract'
import { SharedTasksPage } from '../shared-tasks/SharedTasksPage'
import { useSharedTaskCapability, useSharedTaskScope } from '../shared-tasks/useSharedTasks'

import './tasks-hub.css'

/**
 * One place for a person's tasks: the private list and, when the team allows it,
 * the shared tasks. Each tab keeps its own page key, route and access check; the
 * hub only links them and never reads the other tab's content.
 */
export function TasksHub({
  teamId,
  userId,
  active,
  taskId,
  onSelect,
}: {
  teamId: string
  userId: string
  active: string
  taskId?: string
  onSelect: (key: string) => void
}) {
  const personal = usePersonalTasksEnabled(teamId, userId)
  const shared = useSharedTaskCapability(useSharedTaskScope(teamId))
  const beforeLeave = useRef<((proceed: () => void) => void) | null>(null)
  const mineTab = useRef<HTMLButtonElement>(null)
  const sharedTab = useRef<HTMLButtonElement>(null)
  const openShared = useStableCallback(() => {
    // Team access may have changed while the discard question was open.
    if (!shared.data) return
    sharedTab.current?.focus()
    onSelect(SHARED_TASKS_PAGE)
  })
  const select = (key: string) => {
    if (key === active) return
    if (key === SHARED_TASKS_PAGE) {
      if (beforeLeave.current) beforeLeave.current(openShared)
      else openShared()

      return
    }
    mineTab.current?.focus()
    onSelect(key)
  }
  const tabs = [
    personal || active === PERSONAL_TASKS_PAGE
      ? { key: PERSONAL_TASKS_PAGE, label: t('My tasks') }
      : null,
    shared.data || active === SHARED_TASKS_PAGE
      ? { key: SHARED_TASKS_PAGE, label: t('Shared tasks') }
      : null,
  ].filter((tab) => tab !== null)

  return (
    <div className="tasks-hub">
      {tabs.length > 1 && (
        <div className="tasks-hub-tabs" role="tablist" aria-label={t('My tasks')}>
          {tabs.map((tab) => (
            <button
              key={tab.key}
              ref={tab.key === PERSONAL_TASKS_PAGE ? mineTab : sharedTab}
              type="button"
              role="tab"
              aria-selected={active === tab.key}
              tabIndex={active === tab.key ? 0 : -1}
              onClick={() => select(tab.key)}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
                const at = tabs.findIndex(({ key }) => key === active)
                const next =
                  tabs[(at + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]

                event.preventDefault()
                if (next) select(next.key)
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}
      <div className="tasks-hub-page" role={tabs.length > 1 ? 'tabpanel' : undefined}>
        {active === PERSONAL_TASKS_PAGE ? (
          <PersonalTasksPage
            beforeLeave={beforeLeave}
            scope={taskScope(teamId, userId)}
            taskId={taskId}
          />
        ) : (
          <SharedTasksPage teamId={teamId} />
        )}
      </div>
    </div>
  )
}

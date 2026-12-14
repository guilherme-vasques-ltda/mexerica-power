// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChevronRight, GripVertical } from 'lucide-react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { STATE_ORDER, actionLabel, countStates, sinceLabel, stateLabel } from './model'

import type { AreaGroupView, AreaTask, StateCounts, TaskState } from './model'

/** Ready first, as the people who asked read it: what is done, then what is still going on. */
const BAR_ORDER: TaskState[] = ['done', 'working', 'waiting', 'stopped', 'failed']

export function countText(state: TaskState, count: number) {
  const one = count === 1

  switch (state) {
    case 'waiting':
      return one ? t('1 waiting for you') : t('{count} waiting for you', { count })
    case 'working':
      return one ? t('1 doing') : t('{count} doing', { count })
    case 'done':
      return one ? t('1 done|task') : t('{count} done', { count })
    case 'stopped':
      return one ? t('1 stopped') : t('{count} stopped', { count })
    case 'failed':
      return one ? t('1 with an error') : t('{count} with errors', { count })
  }
}

export function tasksText(count: number) {
  return count === 1 ? t('1 task') : t('{count} tasks', { count })
}

/** How many tasks are in each state, as a bar of real counts and the words under it. */
export function StateSummary({ counts }: { counts: StateCounts }) {
  const shown = BAR_ORDER.filter((state) => counts[state] > 0)

  if (!shown.length) return null

  return (
    <div className="projects-summary">
      <div className="projects-bar" aria-hidden>
        {shown.map((state) => (
          <span key={state} data-state={state} style={{ flexGrow: counts[state] }} />
        ))}
      </div>
      <p className="projects-counts">
        {shown.map((state) => (
          <span key={state} data-state={state}>
            {countText(state, counts[state])}
          </span>
        ))}
      </p>
    </div>
  )
}

export function StateWord({ state }: { state: TaskState }) {
  return (
    <span className="projects-state" data-state={state}>
      {stateLabel(state)}
    </span>
  )
}

export function GroupRow({ group, onOpen }: { group: AreaGroupView; onOpen: () => void }) {
  return (
    <button type="button" className="projects-row projects-group" onClick={onOpen}>
      <span className="projects-row-main">
        <span className="projects-row-title">
          <strong>{group.name}</strong>
          <span className="text-tertiary">{tasksText(group.tasks.length)}</span>
        </span>
        <StateSummary counts={countStates(group.tasks)} />
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary" />
    </button>
  )
}

export function TaskRow({
  task,
  groups,
  currentGroup,
  onAct,
  onMove,
  now,
}: {
  task: AreaTask
  groups: AreaGroupView[]
  currentGroup: string | null
  onAct: (task: AreaTask) => void
  onMove: (task: AreaTask, groupId: string | null) => void
  now: number
}) {
  return (
    <li className="projects-task" data-state={task.state}>
      <GripVertical aria-hidden className="size-3.5 shrink-0 text-tertiary" />
      <span className="projects-task-title">{task.title || t('Untitled task')}</span>
      <StateWord state={task.state} />
      <span className="projects-task-who">{task.who}</span>
      <span className="projects-task-when">{sinceLabel(task.lastActivityAt, now)}</span>
      <AppSelect
        size="sm"
        ariaLabel={t('Move task')}
        value={currentGroup ?? 'loose'}
        onValueChange={(value) => onMove(task, value === 'loose' ? null : value)}
        className="projects-move"
        options={groups.map((group) => ({
          value: group.id ?? 'loose',
          label: group.id ? group.name : t('Loose'),
        }))}
      />
      <button
        type="button"
        className={task.state === 'waiting' ? 'plugin-button primary' : 'projects-act'}
        onClick={() => onAct(task)}
      >
        {actionLabel(task.state)}
      </button>
    </li>
  )
}

export const urgentFirst = (tasks: AreaTask[]) =>
  STATE_ORDER.flatMap((state) => tasks.filter((task) => task.state === state))

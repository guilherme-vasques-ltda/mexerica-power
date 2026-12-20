// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- task card, state board and grouped board share this view module */
import { Columns3, GripVertical, LayoutGrid, Rows3 } from 'lucide-react'
import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { TaskLifecycleMenu } from '../conversation-lifecycle/TaskLifecycleActions'
import { WokeBadge } from '../conversation-lifecycle/WokeBadge'

import { TaskDeliverySummary } from './deliverables/DeliverySummary'
import { countText } from './labels'
import { cardActionLabel, sinceLabel, stateLabel } from './model'
import { StateWord, WhoCell } from './parts'
import { boardStates, dragHintSeen, markDragHintSeen } from './view-state'

import type { AreaGroupView, AreaTask } from './model'
import type { AreaView, BoardBy } from './view-state'
import type { ReactNode } from 'react'

/** Which way the person looks at the tasks; the list opens first. */
export function ViewSwitch({
  view,
  onChange,
}: {
  view: AreaView
  onChange: (v: AreaView) => void
}) {
  const options: [AreaView, string, typeof Rows3][] = [
    ['list', t('List'), Rows3],
    ['cards', t('Cards'), LayoutGrid],
    ['board', t('Board'), Columns3],
  ]

  return (
    <div className="projects-switch" role="group" aria-label={t('View|mode')}>
      {options.map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => onChange(value)}
        >
          <Icon aria-hidden className="size-4" />
          {label}
        </button>
      ))}
    </div>
  )
}

export function BoardBySwitch({ by, onChange }: { by: BoardBy; onChange: (b: BoardBy) => void }) {
  return (
    <div className="projects-switch" role="group" aria-label={t('Board')}>
      <button type="button" aria-pressed={by === 'state'} onClick={() => onChange('state')}>
        {t('By state')}
      </button>
      <button type="button" aria-pressed={by === 'group'} onClick={() => onChange('group')}>
        {t('By group')}
      </button>
    </div>
  )
}

type SummaryProps = { teamId: string; projectId: string }

type CardProps = {
  task: AreaTask
  now: number
  onAct: (task: AreaTask) => void
  /** Offered where the person may move it: the groups, and Loose. */
  move?: {
    groups: AreaGroupView[]
    current: string | null
    onMove: (task: AreaTask, to: string | null) => void
  }
  draggable?: boolean
  /** In a column of its state, the card does not repeat it; its name still says it. */
  inStateColumn?: boolean
  /** Where a done task offers its delivery summary, when the page knows the project. */
  summary?: SummaryProps
  /** The server announced lifecycle and the local switch is on. */
  showLifecycle?: boolean
}

export function TaskCard({
  task,
  now,
  onAct,
  move,
  draggable,
  inStateColumn,
  summary,
  showLifecycle = false,
}: CardProps) {
  return (
    <article
      className="projects-taskcard"
      data-state={task.state}
      aria-label={
        inStateColumn ? `${task.title || t('Untitled task')}, ${stateLabel(task.state)}` : undefined
      }
      draggable={draggable}
      onDragStart={(event) => event.dataTransfer.setData('text/x-mexerica-task', task.ref)}
    >
      <strong>
        {draggable && <GripVertical aria-hidden className="projects-grip size-3.5" />}
        {task.title || t('Untitled task')}
      </strong>
      <span className="projects-taskcard-meta">
        {inStateColumn ? <span /> : <StateWord state={task.state} />}
        {showLifecycle && <WokeBadge reason={task.lifecycle?.wokeReason} />}
        <span className="text-tertiary">{sinceLabel(task.lastActivityAt, now)}</span>
      </span>
      <WhoCell task={task} />
      <span className="projects-taskcard-actions">
        {move && (
          <AppSelect
            size="sm"
            className="projects-move-card"
            ariaLabel={t('Move task')}
            value={move.current ?? 'loose'}
            onValueChange={(value) => move.onMove(task, value === 'loose' ? null : value)}
            options={move.groups.map((group) => ({
              value: group.id ?? 'loose',
              label: group.id ? group.name : t('Loose'),
            }))}
          />
        )}
        <span className="flex items-center gap-2">
          {summary && <TaskDeliverySummary task={task} summary={summary} />}
          {showLifecycle && task.lifecycle && task.sessionId && summary && (
            <TaskLifecycleMenu
              teamId={summary.teamId}
              sessionId={task.sessionId}
              lifecycle={task.lifecycle}
              canArchive={task.canArchive}
            />
          )}
          <button
            type="button"
            className={task.state === 'waiting' ? 'plugin-button primary' : 'projects-act'}
            onClick={() => onAct(task)}
          >
            {cardActionLabel(task)}
          </button>
        </span>
      </span>
    </article>
  )
}

const COLUMN = 8

/** A column's cards, the first few and "See N more" for the rest. */
function ColumnCards({ tasks, card }: { tasks: AreaTask[]; card: (task: AreaTask) => ReactNode }) {
  const [all, setAll] = useState(false)
  const shown = all ? tasks : tasks.slice(0, COLUMN)

  return (
    <>
      {shown.map(card)}
      {tasks.length > shown.length && (
        <button type="button" className="projects-act" onClick={() => setAll(true)}>
          {t('See {count} more', { count: tasks.length - shown.length })}
        </button>
      )}
    </>
  )
}

/** One card per task, more room each. */
export function TaskCards({
  tasks,
  now,
  onAct,
  move,
  summary,
  showLifecycle,
}: Omit<CardProps, 'task'> & { tasks: AreaTask[] }) {
  return (
    <div className="projects-cards">
      {tasks.map((task) => (
        <TaskCard key={task.ref} {...{ task, now, onAct, move, summary, showLifecycle }} />
      ))}
    </div>
  )
}

/** By state: what waits for the person first. Cards never move between states by hand. */
export function StateBoard({
  tasks,
  now,
  onAct,
  summary,
  showLifecycle,
}: {
  tasks: AreaTask[]
  now: number
  onAct: (task: AreaTask) => void
  summary?: SummaryProps
  showLifecycle?: boolean
}) {
  return (
    <div className="projects-board">
      {boardStates(tasks).map((state) => {
        const column = tasks.filter((task) => task.state === state)

        return (
          <section
            key={state}
            className="projects-column"
            data-state={state}
            aria-label={stateLabel(state)}
          >
            <h3>
              <StateWord state={state} />
              <span className="text-tertiary">{column.length}</span>
            </h3>
            <ColumnCards
              tasks={column}
              card={(task) => (
                <TaskCard
                  key={task.ref}
                  task={task}
                  now={now}
                  onAct={onAct}
                  inStateColumn
                  summary={summary}
                  showLifecycle={showLifecycle}
                />
              )}
            />
          </section>
        )
      })}
    </div>
  )
}

/** By group: a column per group and Loose; dragging, or the move button, only changes the group. */
export function GroupBoard({
  views,
  now,
  onAct,
  onMove,
  summary,
  showLifecycle,
}: {
  views: AreaGroupView[]
  now: number
  onAct: (task: AreaTask) => void
  onMove: (task: AreaTask, to: string | null) => void
  summary?: SummaryProps
  showLifecycle?: boolean
}) {
  const [over, setOver] = useState<string | null>(null)
  const [hint, setHint] = useState(() => !dragHintSeen())
  const all = views.flatMap((view) => view.tasks)

  return (
    <>
      {hint && <p className="projects-hint">{t('Drag a task to change its group.')}</p>}
      <div className="projects-board">
        {views.map((view) => {
          const key = view.id ?? 'loose'

          return (
            <section
              key={key}
              className="projects-column"
              aria-label={view.name}
              data-over={over === key || undefined}
              onDragOver={(event) => {
                event.preventDefault()
                setOver(key)
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(event) => {
                event.preventDefault()
                setOver(null)
                const task = all.find(
                  (item) => item.ref === event.dataTransfer.getData('text/x-mexerica-task'),
                )

                if (!task || view.tasks.includes(task)) return
                onMove(task, view.id)
                setHint(false)
                markDragHintSeen()
              }}
            >
              <h3>
                <strong>{view.name}</strong>
                <span className="text-tertiary">{view.tasks.length}</span>
              </h3>
              {view.tasks.some((task) => task.state === 'waiting') && (
                <p className="projects-column-counts">
                  {countText(
                    'waiting',
                    view.tasks.filter((task) => task.state === 'waiting').length,
                  )}
                </p>
              )}
              <ColumnCards
                tasks={view.tasks}
                card={(task) => (
                  <TaskCard
                    key={task.ref}
                    task={task}
                    now={now}
                    onAct={onAct}
                    draggable
                    move={{ groups: views, current: view.id, onMove }}
                    summary={summary}
                    showLifecycle={showLifecycle}
                  />
                )}
              />
            </section>
          )
        })}
      </div>
    </>
  )
}

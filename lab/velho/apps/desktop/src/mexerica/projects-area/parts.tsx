// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChevronRight, GripVertical } from 'lucide-react'

import { ChatIcon } from '../../components/channels/channelParts'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { TaskLifecycleMenu } from '../conversation-lifecycle/TaskLifecycleActions'
import { WokeBadge } from '../conversation-lifecycle/WokeBadge'
import { ProviderMark } from '../plugins/ProviderMark'
import { CopyPromptLinkButton } from '../prompt-link/CopyPromptLinkButton'

import { TaskDeliverySummary } from './deliverables/DeliverySummary'
import { countText, tasksText } from './labels'
import { actionLabel, countStates, sinceLabel, stateLabel } from './model'

import type { AreaGroupView, AreaTask, StateCounts, TaskState } from './model'
import type { RefObject } from 'react'

/** Ready first, as the people who asked read it: what is done, then what is still going on. */
const BAR_ORDER: TaskState[] = ['done', 'working', 'waiting', 'stopped', 'failed']

/** How many tasks are in each state, as a bar of real counts and the words under it. */
export function StateSummary({
  counts,
  waitingFilter,
}: {
  counts: StateCounts
  /** Where the tasks are listed, what waits for the person also filters them. */
  waitingFilter?: {
    active: boolean
    onToggle: () => void
    ref: RefObject<HTMLButtonElement | null>
  }
}) {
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
        {shown.map((state) =>
          state === 'waiting' && waitingFilter ? (
            <button
              key={state}
              ref={waitingFilter.ref}
              type="button"
              data-state={state}
              aria-pressed={waitingFilter.active}
              onClick={waitingFilter.onToggle}
            >
              {countText(state, counts[state])}
            </button>
          ) : (
            <span key={state} data-state={state}>
              {countText(state, counts[state])}
            </span>
          ),
        )}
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

/** Who does it: the person's Bot with its face, a captain with the service's mark, or the agent. */
export function WhoCell({ task }: { task: AreaTask }) {
  return (
    <span
      className="projects-who"
      title={task.runtime && task.runtime !== task.who ? task.runtime : undefined}
    >
      {task.bot ? (
        <ChatIcon
          size={22}
          title={task.who}
          faces={[
            {
              id: task.bot.id,
              name: task.who,
              agent: {
                ...(task.bot.avatar && { avatar: task.bot.avatar }),
                ...(task.bot.avatarBackground && { avatarBackground: task.bot.avatarBackground }),
              },
            },
          ]}
        />
      ) : (
        task.source === 'capy' && <ProviderMark provider="capy" />
      )}
      <span className="projects-who-name">{task.who}</span>
      {task.bot && task.runtime && <span className="projects-who-runtime">{task.runtime}</span>}
    </span>
  )
}

export function TaskRow({
  task,
  groups,
  currentGroup,
  onAct,
  onMove,
  now,
  summary,
  showLifecycle,
}: {
  task: AreaTask
  groups: AreaGroupView[]
  currentGroup: string | null
  onAct: (task: AreaTask) => void
  onMove: (task: AreaTask, groupId: string | null) => void
  now: number
  summary?: { teamId: string; projectId: string }
  /** The server announced lifecycle and the local switch is on. */
  showLifecycle?: boolean
}) {
  return (
    <li className="projects-task" data-state={task.state}>
      <GripVertical aria-hidden className="size-3.5 shrink-0 text-tertiary" />
      <span className="projects-task-title-cell">
        <span className="projects-task-title">{task.title || t('Untitled task')}</span>
        {showLifecycle && <WokeBadge reason={task.lifecycle?.wokeReason} />}
        <TaskDeliverySummary task={task} summary={summary} />
      </span>
      <StateWord state={task.state} />
      <WhoCell task={task} />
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
      {showLifecycle && task.lifecycle && task.sessionId && summary && (
        <TaskLifecycleMenu
          teamId={summary.teamId}
          sessionId={task.sessionId}
          lifecycle={task.lifecycle}
          canArchive={task.canArchive}
        />
      )}
      {summary && task.title && (
        <CopyPromptLinkButton
          input={{
            prompt: task.title,
            title: task.title,
            projectId: summary.projectId,
            teamId: summary.teamId,
          }}
          label={t('Copy request link')}
        />
      )}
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

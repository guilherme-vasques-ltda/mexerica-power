// The header of a Trabalho open in its project: where it sits, how it stands and what to do about it.
import { clsx } from 'clsx'
import { CheckCircle2, Play, RotateCcw, Square } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { useConversationLifecycleEnabled } from '../../conversation-lifecycle/preference'
import { useConversationLifecycleActions } from '../../conversation-lifecycle/queries'
import { TaskLifecycleMenu } from '../../conversation-lifecycle/TaskLifecycleActions'
import { PART_STATUSES, wordTone } from '../../delegation-card/partStatusView'
import { ProgressWheel } from '../../delegation-card/ProgressWheel'
import { BranchSummary } from '../../work-tree/BranchSummary'

import type { WorkTreeActions } from '../../work-tree/actions'
import type { WorkRow } from '../../work-tree/tree'
import type { AreaTask } from '../model'

const titleOf = (row: WorkRow) =>
  row.conversation.title || row.conversation.firstMessage || t('Untitled task')

/** The project, then each Trabalho this one came from, over its own name. */
export function WorkTitle({
  projectName,
  above,
  row,
  onProject,
  onOpen,
}: {
  projectName: string
  above: WorkRow[]
  row: WorkRow
  onProject: () => void
  onOpen: (id: string) => void
}) {
  return (
    <div className="project-home-title">
      <nav aria-label={projectName} className="project-home-crumbs">
        <button type="button" onClick={onProject}>
          {projectName}
        </button>
        {above.map((step) => (
          <button
            key={step.conversation.sessionId}
            type="button"
            onClick={() => onOpen(step.conversation.sessionId)}
          >
            {titleOf(step)}
          </button>
        ))}
      </nav>
      <h1>{titleOf(row)}</h1>
    </div>
  )
}

export function WorkState({ row }: { row: WorkRow }) {
  const { Icon, tone, label } = PART_STATUSES[row.state]

  return (
    <span className="project-home-state">
      {row.hasChildren ? (
        <>
          <ProgressWheel statuses={row.ends ?? [row.state]} className="size-[18px]" />
          <span>
            {row.inside ? <BranchSummary ends={row.ends ?? []} ready most={2} /> : label()}
          </span>
        </>
      ) : (
        <>
          <Icon
            aria-hidden
            className={clsx(
              'size-4 shrink-0',
              tone,
              row.state === 'running' && 'motion-safe:animate-spin',
            )}
          />
          <span className={wordTone(row.state)}>
            {label()}
            {'onCloud' in row.conversation && row.state === 'running' && ' na nuvem'}
          </span>
        </>
      )}
    </span>
  )
}

export function WorkButtons({
  teamId,
  task,
  row,
  actions,
}: {
  teamId: string
  task: AreaTask
  row: WorkRow
  actions: WorkTreeActions
}) {
  const settles = useConversationLifecycleEnabled()
  const { setState, pending } = useConversationLifecycleActions(teamId)
  const { sessionId } = row.conversation
  const toReview = settles && Boolean(task.lifecycle) && row.state === 'review' && !row.inside
  const resumes = !row.hasChildren && !actions.busy(row) && actions.canResume(row)

  return (
    <>
      {toReview && (
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() => void setState(sessionId, { state: 'settled' })}
        >
          <CheckCircle2 aria-hidden className="size-3.5" />
          {t('Mark task as done')}
        </Button>
      )}
      {resumes && row.state === 'failed' && (
        <Button size="sm" variant="secondary" onClick={() => actions.onRetry(row)}>
          <RotateCcw aria-hidden className="size-3.5" />
          {t('Try again')}
        </Button>
      )}
      {resumes && row.state === 'stopped' && (
        <Button size="sm" variant="secondary" onClick={() => actions.onResume(row)}>
          <Play aria-hidden className="size-3.5" />
          {t('Continue')}
        </Button>
      )}
      {actions.canStop(row) && (
        <Button size="sm" variant="secondary" onClick={() => actions.onStop(row)}>
          <Square aria-hidden className="size-3" />
          {row.hasChildren ? t('Stop all|tasks') : t('Stop')}
        </Button>
      )}
      {task.lifecycle && (
        <TaskLifecycleMenu
          teamId={teamId}
          sessionId={sessionId}
          lifecycle={task.lifecycle}
          canArchive={task.canArchive}
          settles={!toReview}
        />
      )}
    </>
  )
}

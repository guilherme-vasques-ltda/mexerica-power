// One open issue in the panel: what it is, how far it got and the Task on it.
import { Plus } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { taskWord } from '../copy'
import { ProgressRing } from '../marks'

import type { Issue, IssueTask } from '../../../../shared/mexerica/project-issues/model'

export function PanelRow({
  issue,
  task,
  running,
  onOpen,
  onStart,
}: {
  issue: Issue
  task: IssueTask | undefined
  running: boolean
  onOpen: () => void
  /** Missing for who may not start a Task. */
  onStart?: () => void
}) {
  const { done, total } = issue.subIssues
  const progress = done !== null && total ? { done, total } : undefined

  return (
    <li className="py-1">
      <button
        type="button"
        data-panel-issue={issue.id}
        onClick={onOpen}
        className="flex w-full cursor-pointer items-baseline gap-2 rounded-lg px-2 py-1 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        <span className="shrink-0 text-[12px] tabular-nums text-tertiary" dir="ltr">
          {issue.identifier}
        </span>
        <span className="line-clamp-2 min-w-0 text-[13px] font-semibold text-main" dir="auto">
          {issue.title}
        </span>
      </button>
      {(progress || task) && (
        <p className="flex items-center gap-1.5 px-2 text-[12.5px] text-secondary">
          {progress && (
            <>
              <ProgressRing done={progress.done} total={progress.total} />
              {t('{done} of {total} sub-issues done', progress)}
            </>
          )}
          {progress && task && <span aria-hidden>·</span>}
          {task && (
            <span className={running ? 'font-semibold text-status-success' : ''}>
              {taskWord(task.status, running)}
            </span>
          )}
        </p>
      )}
      {!task && onStart && (
        <Button
          variant="ghost"
          size="xs"
          className="text-link"
          onClick={onStart}
          aria-label={t('Start a Task on {id}', { id: issue.identifier })}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          {t('Start Task')}
        </Button>
      )}
    </li>
  )
}

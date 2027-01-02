// One sub-issue: open, change, move among its sisters or take it out.
import { ChevronRight, Ellipsis, GripVertical } from 'lucide-react'

import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'
import { useBoard } from '../context'
import { ProgressRing } from '../marks'
import { isDone } from '../model'
import { AssigneeButton, StateButton, TaskBadge } from '../parts'

import type { Issue } from '../../../../shared/mexerica/project-issues/model'

const SISTER = 'application/x-mexerica-sub-issue'

export function SubIssueRow({
  issue,
  depth,
  index,
  onOpen,
  onMore,
  onMove,
}: {
  issue: Issue
  depth: number
  /** Its place among its sisters. */
  index: number
  onOpen: (issueId: string) => void
  onMore: (issue: Issue, anchor: Element, index: number) => void
  onMove: (issueId: string, to: number) => void
}) {
  const { canWrite, expanded, toggle } = useBoard()
  const { done, total, more } = issue.subIssues
  const key = `page:${issue.id}`
  const open = expanded.has(key)
  const type = `${SISTER}:${issue.parentId}`

  return (
    <div
      data-sub={issue.id}
      draggable={canWrite}
      onDragStart={(event) => {
        event.dataTransfer.setData(type, issue.id)
        event.dataTransfer.setData(SISTER, issue.id)
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(type)) event.preventDefault()
      }}
      onDrop={(event) => {
        const id = event.dataTransfer.getData(type)

        if (!id) return
        event.preventDefault()
        onMove(id, index)
      }}
      onKeyDown={(event) => {
        if (!canWrite || !event.altKey || !/^Arrow(Up|Down)$/.test(event.key)) return
        event.preventDefault()
        onMove(issue.id, index + (event.key === 'ArrowUp' ? -1 : 1))
      }}
      className="group flex min-h-[42px] items-center gap-0.5 border-t border-line-control/60 pe-2 hover:bg-state-hover"
      style={{ paddingInlineStart: 2 + Math.min(depth, 6) * 24 }}
    >
      <GripVertical
        className={`h-4 w-4 shrink-0 text-tertiary opacity-0 ${canWrite ? 'cursor-grab group-focus-within:opacity-100 group-hover:opacity-100' : ''}`}
        aria-hidden
      />
      {more || total ? (
        <button
          type="button"
          aria-expanded={open}
          aria-label={t('Sub-issues of {id}', { id: issue.identifier })}
          onClick={() => toggle(key)}
          className="inline-grid h-8 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-secondary outline-none hover:bg-surface-muted focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          <ChevronRight
            className={`h-4 w-4 ${open ? 'rotate-90' : 'rtl:rotate-180'}`}
            aria-hidden
          />
        </button>
      ) : (
        <span className="w-6 shrink-0" />
      )}
      <StateButton issue={issue} />
      <button
        type="button"
        data-open={issue.id}
        onClick={() => onOpen(issue.id)}
        className="flex min-h-[42px] min-w-0 flex-1 cursor-pointer items-center gap-2 ps-1 text-start outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
      >
        <span
          className={`truncate text-[13px] font-medium ${isDone(issue.state.type) ? 'text-secondary' : 'text-main'}`}
          dir="auto"
        >
          {issue.title}
        </span>
        {done !== null && total ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-[12px] text-secondary">
            <ProgressRing done={done} total={total} />
            {t('{done} of {total}', { done, total })}
          </span>
        ) : null}
      </button>
      <TaskBadge issueId={issue.id} />
      <AssigneeButton issue={issue} />
      <span className="min-w-[50px] text-end text-[12.5px] tabular-nums text-tertiary" dir="ltr">
        {issue.identifier}
      </span>
      {canWrite && (
        <IconButton
          label={t('More actions for {id}', { id: issue.identifier })}
          icon={<Ellipsis aria-hidden />}
          onClick={(event) => onMore(issue, event.currentTarget, index)}
        />
      )}
    </div>
  )
}

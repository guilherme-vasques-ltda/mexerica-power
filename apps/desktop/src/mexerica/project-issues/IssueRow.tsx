import { useInfiniteQuery } from '@tanstack/react-query'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { useBoard } from './context'
import { dayText, isOverdue } from './copy'
import { LabelPill } from './marks'
import { isDone } from './model'
import {
  AssigneeButton,
  PriorityButton,
  StateButton,
  SubIssuePill,
  SyncBadge,
  TaskBadge,
} from './parts'
import { childrenQuery } from './queries'

import type { Issue } from '../../../shared/mexerica/project-issues/model'

/** Deeper levels keep the same indent, so titles stay readable. */
const INDENT = 6

export function DueDate({ issue }: { issue: Issue }) {
  if (!issue.dueDate) return null
  const late = !isDone(issue.state.type) && isOverdue(issue.dueDate)

  return (
    <span className={`whitespace-nowrap ${late ? 'text-status-danger' : ''}`}>
      {dayText(issue.dueDate)}
      {late && <span className="sr-only">{t('Overdue')}</span>}
    </span>
  )
}

export function IssueRow({ issue, depth = 0 }: { issue: Issue; depth?: number }) {
  const { open, expanded, current } = useBoard()

  return (
    <>
      <li
        data-issue={issue.id}
        aria-current={current === issue.id || undefined}
        className="flex min-h-[42px] items-center gap-0.5 border-b border-line-control/40 pe-3.5 ps-2.5 hover:bg-state-hover focus-within:bg-state-selected aria-[current]:bg-state-selected"
        style={depth ? { paddingInlineStart: 10 + Math.min(depth, INDENT) * 26 } : undefined}
      >
        <PriorityButton issue={issue} />
        <StateButton issue={issue} />
        <button
          type="button"
          data-open={issue.id}
          onClick={() => open(issue.id)}
          className="flex min-h-[42px] min-w-0 flex-1 cursor-pointer items-center gap-x-2.5 text-start [@container_issues_(max-width:520px)]:flex-wrap [@container_issues_(max-width:520px)]:py-1.5 outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
        >
          <span className="w-[58px] shrink-0 text-[12.5px] tabular-nums text-tertiary" dir="ltr">
            {issue.identifier}
          </span>
          <span
            className="min-w-[80px] truncate text-[13px] font-medium text-main [@container_issues_(max-width:520px)]:w-[calc(100%-68px)]"
            dir="auto"
          >
            {issue.title}
          </span>
          <span className="ms-auto flex shrink-0 items-center gap-2 ps-2 text-[12px] text-secondary [@container_issues_(max-width:520px)]:me-auto [@container_issues_(max-width:520px)]:ms-[68px] [@container_issues_(max-width:520px)]:ps-0">
            <TaskBadge issueId={issue.id} />
            <span className="flex items-center gap-2 empty:hidden [@container_issues_(max-width:680px)]:hidden">
              {issue.labels.map((label) => (
                <LabelPill key={label.id} label={label} />
              ))}
            </span>
            <DueDate issue={issue} />
          </span>
        </button>
        <SyncBadge issueId={issue.id} />
        <SubIssuePill issue={issue} place="list" />
        <AssigneeButton issue={issue} />
      </li>
      {expanded.has(`list:${issue.id}`) && <SubRows parentId={issue.id} depth={depth + 1} />}
    </>
  )
}

function SubRows({ parentId, depth }: { parentId: string; depth: number }) {
  const { at } = useBoard()
  const children = useInfiniteQuery(childrenQuery(at, parentId), queryClient)

  if (!children.data)
    return (
      <li role="status" className="px-3.5 py-2 ps-16 text-[12.5px] text-tertiary">
        {children.isError ? t('Could not load the sub-issues.') : t('Loading…')}
      </li>
    )

  return (
    <>
      {children.data.pages.flatMap((page) =>
        page.issues.map((child) => <IssueRow key={child.id} issue={child} depth={depth} />),
      )}
      {children.hasNextPage && (
        <li className="ps-16">
          <Button
            variant="ghost"
            size="xs"
            disabled={children.isFetchingNextPage}
            onClick={() => void children.fetchNextPage()}
          >
            {t('Show more')}
          </Button>
        </li>
      )}
    </>
  )
}

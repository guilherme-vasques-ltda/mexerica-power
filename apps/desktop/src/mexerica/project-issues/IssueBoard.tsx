import { useInfiniteQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { useBoard } from './context'
import { LabelPill } from './marks'
import { DueDate } from './IssueRow'
import {
  AssigneeButton,
  IssueStateMark,
  PriorityButton,
  StateButton,
  SubIssuePill,
  SyncBadge,
  TaskBadge,
} from './parts'
import { childrenQuery } from './queries'

import type { Group } from './model'
import type { Issue } from '../../../shared/mexerica/project-issues/model'

const DRAG = 'application/x-mexerica-issue'

export function IssueBoard({
  columns,
  onMove,
  onCreate,
}: {
  columns: Group[]
  onMove: (issue: Issue, column: Group) => void
  onCreate?: (column: Group) => void
}) {
  const { meta, canWrite } = useBoard()
  const [over, setOver] = useState<string | null>(null)
  const issues = columns.flatMap((column) => column.issues)
  const drop = (id: string, column: Group) => {
    const issue = issues.find((each) => each.id === id)

    if (!issue) return
    if (issue.team.id !== column.teamId) toast.error(t('This status belongs to another team.'))
    else if (issue.state.id !== column.key) onMove(issue, column)
  }

  return (
    <div className="flex min-h-full w-max gap-2.5 px-[var(--issues-edge,0.875rem)] pb-5 pt-1">
      {columns.map((column) => (
        <section
          key={column.key}
          data-column={column.key}
          aria-label={column.state!.name}
          onDragOver={(event) => {
            if (!canWrite || !event.dataTransfer.types.includes(DRAG)) return
            event.preventDefault()
            setOver(column.key)
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null)
          }}
          onDrop={(event) => {
            event.preventDefault()
            setOver(null)
            drop(event.dataTransfer.getData(DRAG), column)
          }}
          className={`flex w-[286px] flex-col gap-2 rounded-xl bg-surface-panel px-2 pb-2.5 pt-1 ${over === column.key ? 'outline outline-2 outline-line-focus' : ''}`}
        >
          <header className="flex min-h-9 items-center gap-2 ps-1 text-[13px]">
            <IssueStateMark
              issue={{
                state: column.state!,
                team: meta!.teams.find((team) => team.id === column.teamId)!,
              }}
            />
            <h2 className="truncate font-semibold text-main">{column.state!.name}</h2>
            {meta!.teams.length > 1 && (
              <span className="truncate text-tertiary">
                {meta!.teams.find((team) => team.id === column.teamId)!.name}
              </span>
            )}
            <span className="tabular-nums text-tertiary">{column.issues.length}</span>
            {onCreate && (
              <IconButton
                className="ms-auto"
                label={t('Create here')}
                icon={<Plus aria-hidden />}
                onClick={() => onCreate(column)}
              />
            )}
          </header>
          <ul className="grid gap-2">
            {column.issues.map((issue) => (
              <Card key={issue.id} issue={issue} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function Card({ issue }: { issue: Issue }) {
  const { canWrite, open, expanded, current } = useBoard()

  return (
    <li
      data-issue={issue.id}
      aria-current={current === issue.id || undefined}
      draggable={canWrite}
      onDragStart={(event) => event.dataTransfer.setData(DRAG, issue.id)}
      className="grid gap-[7px] rounded-[10px] border border-line-control bg-surface-raised px-2.5 py-2 hover:border-line-focus aria-[current]:bg-state-selected"
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          data-open={issue.id}
          onClick={() => open(issue.id)}
          className="grid min-w-0 flex-1 cursor-pointer gap-1 text-start outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          <span className="text-[12px] tabular-nums text-tertiary" dir="ltr">
            {issue.identifier}
          </span>
          <span className="break-words text-[13px] font-medium text-main" dir="auto">
            {issue.title}
          </span>
        </button>
        <AssigneeButton issue={issue} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-secondary">
        <PriorityButton issue={issue} />
        <StateButton issue={issue} />
        {issue.labels.map((label) => (
          <LabelPill key={label.id} label={label} />
        ))}
        <DueDate issue={issue} />
        <TaskBadge issueId={issue.id} />
        <SyncBadge issueId={issue.id} />
        <SubIssuePill issue={issue} place="board" />
      </div>
      {expanded.has(`board:${issue.id}`) && <SubList parentId={issue.id} />}
    </li>
  )
}

function SubList({ parentId }: { parentId: string }) {
  const { at, open } = useBoard()
  const children = useInfiniteQuery(childrenQuery(at, parentId), queryClient)

  if (!children.data)
    return (
      <p role="status" className="text-[12.5px] text-tertiary">
        {children.isError ? t('Could not load the sub-issues.') : t('Loading…')}
      </p>
    )

  return (
    <ul className="border-t border-line-control/60 pt-1">
      {children.data.pages
        .flatMap((page) => page.issues)
        .map((child) => (
          <li key={child.id}>
            <button
              type="button"
              data-open={child.id}
              onClick={() => open(child.id)}
              className="flex min-h-7 w-full cursor-pointer items-center gap-2 text-start text-[12.5px] text-main outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
            >
              <IssueStateMark issue={child} />
              <span className="truncate" dir="auto">
                {child.title}
              </span>
            </button>
          </li>
        ))}
      {children.hasNextPage && (
        <li>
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
    </ul>
  )
}

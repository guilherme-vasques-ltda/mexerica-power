// The sub-issues of the issue: how many are ready, the list, and making or linking more.
import { useInfiniteQuery } from '@tanstack/react-query'
import { ChevronRight, Link, Plus, Split } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { useCapability } from '../../projects/queries'
import { useBoard } from '../context'
import { isDone } from '../model'
import { childrenQuery } from '../queries'

import { LinkIssueDialog } from './LinkIssueDialog'
import { NewSubIssues } from './NewSubIssues'
import { SplitDialog } from './SplitDialog'
import { SubIssueLevel } from './SubIssueLevel'

import type { Issue } from '../../../../shared/mexerica/project-issues/model'

function Bar({ children }: { children: Issue[] }) {
  const rank = (issue: Issue) =>
    isDone(issue.state.type) ? 0 : issue.state.type === 'started' ? 1 : 2
  const tone = ['bg-status-success', 'bg-line-brand', 'bg-surface-sunken']

  return (
    <span className="ms-auto flex max-w-[220px] flex-1 gap-[3px]" aria-hidden>
      {children
        .map(rank)
        .sort((a, b) => a - b)
        .map((each, index) => (
          <i key={index} className={`h-2 flex-1 rounded-sm ${tone[each]}`} />
        ))}
    </span>
  )
}

export function SubIssues({
  issue,
  excluded,
  adding,
  onAdding,
  onOpen,
  onOpenTask,
}: {
  issue: Issue
  excluded: string[]
  adding: boolean
  onAdding: (adding: boolean) => void
  onOpen: (issueId: string) => void
  onOpenTask?: (sessionId: string) => void
}) {
  const { at, canWrite, expanded, toggle } = useBoard()
  const children = useInfiniteQuery(childrenQuery(at, issue.id), queryClient)
  const [linking, setLinking] = useState(false)
  const [splitting, setSplitting] = useState(false)
  const canSplit = useCapability(at.teamId, 'issueSplit')
  const list = children.data?.pages.flatMap((page) => page.issues) ?? []
  const { done, total } = issue.subIssues
  const key = `closed:${issue.id}`
  const closed = expanded.has(key)
  const actions = canWrite && (
    <div className="flex flex-wrap gap-1">
      <Button variant="ghost" size="sm" onClick={() => onAdding(true)}>
        <Plus className="h-4 w-4" aria-hidden />
        {t('Create sub-issue')}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setLinking(true)}>
        <Link className="h-4 w-4" aria-hidden />
        {t('Link existing')}
      </Button>
      {canSplit && (
        <Button variant="ghost" size="sm" onClick={() => setSplitting(true)}>
          <Split className="h-4 w-4" aria-hidden />
          {t('Split with Agent')}
        </Button>
      )}
    </div>
  )
  const empty = !list.length && !total && !issue.subIssues.more && !children.isError
  const open = empty || !closed

  return (
    <>
      {/* One section before and after the first sub-issue, so what is being written stays. */}
      <section
        aria-label={t('Sub-issues')}
        className={empty ? 'mt-2.5' : 'mt-5 overflow-clip rounded-2xl border border-line-control'}
      >
        {!empty && (
          <header className="flex min-h-[46px] items-center gap-2 bg-surface-panel pe-3.5 ps-2">
            <button
              type="button"
              aria-expanded={!closed}
              aria-label={t('Show or hide sub-issues')}
              onClick={() => toggle(key)}
              className="inline-grid h-8 w-6 cursor-pointer place-items-center rounded-md text-secondary outline-none hover:bg-surface-muted focus-visible:ring-1 focus-visible:ring-line-focus"
            >
              <ChevronRight
                className={`h-4 w-4 ${closed ? 'rtl:rotate-180' : 'rotate-90'}`}
                aria-hidden
              />
            </button>
            <h2 className="text-[14px] font-semibold text-main">{t('Sub-issues')}</h2>
            {done !== null && total !== null && (
              <span className="whitespace-nowrap text-[13px] text-secondary">
                {t('{done} of {total}', { done, total })}
              </span>
            )}
            {!children.hasNextPage && <Bar>{list}</Bar>}
          </header>
        )}
        {!empty && !closed && (
          <SubIssueLevel parentId={issue.id} depth={0} onOpen={onOpen} onOpenTask={onOpenTask} />
        )}
        {empty && <div className="-ms-2">{actions}</div>}
        {open && adding && <NewSubIssues parent={issue} onClose={() => onAdding(false)} />}
        {!empty && !closed && actions && (
          <div className="border-t border-line-control/60 px-2 py-1.5">{actions}</div>
        )}
      </section>
      {linking && (
        <LinkIssueDialog
          parentId={issue.id}
          excluded={excluded}
          onClose={() => setLinking(false)}
        />
      )}
      {splitting && (
        <SplitDialog
          issue={issue}
          onClose={() => setSplitting(false)}
          onByHand={() => {
            setSplitting(false)
            if (closed) toggle(key)
            onAdding(true)
          }}
        />
      )}
    </>
  )
}

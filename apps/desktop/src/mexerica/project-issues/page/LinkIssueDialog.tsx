// Making an issue that already exists a sub-issue of this one.
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { useUpdateIssue } from '../actions'
import { useBoard } from '../context'
import { IssueStateMark } from '../parts'
import { issuesQuery } from '../queries'

export function LinkIssueDialog({
  parentId,
  excluded,
  onClose,
}: {
  parentId: string
  /** The issue itself and its parents. */
  excluded: string[]
  onClose: () => void
}) {
  const { at } = useBoard()
  const [q, setQ] = useState('')
  const found = useInfiniteQuery(issuesQuery(at, q.trim() ? { q: q.trim() } : {}), queryClient)
  const { update } = useUpdateIssue(at)
  const list = (found.data?.pages.flatMap((page) => page.issues) ?? []).filter(
    (issue) => !excluded.includes(issue.id) && issue.parentId !== parentId,
  )

  return (
    <Modal open onClose={onClose} title={t('Link an existing issue')}>
      <div className="px-5 pb-4">
        <input
          autoFocus
          aria-label={t('Search')}
          placeholder={t('Search')}
          dir="auto"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          className="w-full rounded-lg border border-line-control bg-surface-raised px-2.5 py-2 text-[13px] text-main outline-none focus:border-line-focus"
        />
        <ul className="mt-2 max-h-72 overflow-auto scrollbar-thin">
          {list.map((issue) => (
            <li key={issue.id}>
              <button
                type="button"
                onClick={() => {
                  update({ issue, changes: { parentId }, shown: { parentId } })
                  onClose()
                }}
                className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-start text-[13px] text-main outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
              >
                <IssueStateMark issue={issue} />
                <span className="text-tertiary" dir="ltr">
                  {issue.identifier}
                </span>
                <span className="truncate" dir="auto">
                  {issue.title}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {!list.length && (
          <p role="status" className="py-2 text-[13px] text-tertiary">
            {found.isPending ? t('Loading…') : t('Nothing found.')}
          </p>
        )}
      </div>
    </Modal>
  )
}

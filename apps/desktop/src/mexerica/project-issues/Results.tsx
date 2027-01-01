// What the filters found: the list or the board, or why there is neither.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { IssueBoard } from './IssueBoard'
import { IssueList } from './IssueList'
import { boardColumns } from './model'
import { Notice } from './Notice'

import type { CreateStart } from './CreateDialog'
import type { Group, View } from './model'
import type { useIssueData } from './useIssueData'
import type { Issue } from '../../../shared/mexerica/project-issues/model'

export function Results({
  data,
  view,
  groups,
  showDone,
  closed,
  name,
  onFold,
  onCreate,
  onMove,
  onClear,
}: {
  data: ReturnType<typeof useIssueData>
  view: View
  groups: Group[]
  showDone: boolean
  closed: ReadonlySet<string>
  /** What the project is linked to. */
  name: string
  onFold: (key: string) => void
  onCreate?: (start?: CreateStart) => void
  onMove: (issue: Issue, column: Group) => void
  onClear: () => void
}) {
  const meta = data.meta.data

  if ((data.list.isError && !data.list.data) || (data.meta.isError && !meta))
    return (
      <Notice
        title={t('Could not load the issues')}
        text={t('Check your connection and try again.')}
      >
        <Button
          size="sm"
          onClick={() => {
            void data.meta.refetch()
            void data.list.refetch()
          }}
        >
          {t('Try again')}
        </Button>
      </Notice>
    )
  if (data.list.isPending || !meta) return <Skeleton />
  if (!data.issues.length)
    return data.filtered ? (
      <Notice title={t('No issue found')} text={t('Change the search or remove a filter.')}>
        <Button variant="secondary" size="sm" onClick={onClear}>
          {t('Clear filters')}
        </Button>
      </Notice>
    ) : (
      <Notice
        title={t('No issues here yet')}
        text={t('When there are issues in {name}, they show up here.', { name })}
      >
        {onCreate && (
          <Button size="sm" onClick={() => onCreate()}>
            {t('Create issue')}
          </Button>
        )}
      </Notice>
    )

  return (
    <>
      {view === 'board' ? (
        <IssueBoard
          columns={boardColumns(data.issues, meta, showDone)}
          onCreate={
            onCreate && ((column) => onCreate({ teamId: column.teamId, stateId: column.key }))
          }
          onMove={onMove}
        />
      ) : (
        <IssueList
          groups={groups}
          closed={closed}
          more={data.list.hasNextPage}
          onFold={onFold}
          onCreate={
            onCreate &&
            ((group) => onCreate(group.state ? { teamId: group.teamId, stateId: group.key } : {}))
          }
        />
      )}
      {data.list.hasNextPage && (
        <div className="flex justify-center py-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={data.list.isFetchingNextPage}
            onClick={() => void data.list.fetchNextPage()}
          >
            {data.list.isFetchingNextPage ? t('Loading…') : t('Load more')}
          </Button>
        </div>
      )}
    </>
  )
}

function Skeleton() {
  return (
    <div
      role="status"
      aria-label={t('Loading…')}
      className="grid gap-px px-[var(--issues-edge,0.875rem)]"
    >
      {Array.from({ length: 9 }, (_, index) => (
        <div key={index} className="flex h-[42px] items-center gap-3">
          <span className="h-4 w-4 animate-pulse rounded-full bg-surface-sunken motion-reduce:animate-none" />
          <span className="h-3 w-14 animate-pulse rounded bg-surface-sunken motion-reduce:animate-none" />
          <span
            className="h-3 animate-pulse rounded bg-surface-sunken motion-reduce:animate-none"
            style={{ width: `${30 + ((index * 17) % 40)}%` }}
          />
        </div>
      ))}
    </div>
  )
}

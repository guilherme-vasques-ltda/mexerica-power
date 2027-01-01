// The page of one issue: what it says, what is happening, its parts and what happened.
import { useInfiniteQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ProjectBridgeError } from '../../projects-area/project-bridge'
import { useBoard } from '../context'
import { Notice } from '../Notice'
import { childrenQuery } from '../queries'

import { IssueBody } from './IssueBody'
import { PageHeader } from './PageHeader'
import { byId, detailQuery } from './queries'
import { usePageKeys } from './usePageKeys'

import type { Issue } from '../../../../shared/mexerica/project-issues/model'
import type { ReactNode } from 'react'
import type { Place } from './PageHeader'
import type { Spot } from './usePlace'

export type IssuePageProps = {
  issueId: string
  /** Offline or read only, under the header. */
  notice?: ReactNode
  /** The list the person came from, for previous and next. */
  order: string[]
  /** Whether the Agent writes to Linear for this person. */
  writes: boolean
  backTo?: string
  spots: Map<string, Spot>
  onBack: () => void
  /** Another issue in the place of this one. */
  onGo: (issueId: string) => void
  /** Deeper: the way back returns here. */
  onOpen: (issueId: string, spot: Spot) => void
  onCreate: () => void
  onHelp: () => void
  onOpenTask?: (sessionId: string) => void
}

function placeIn(list: string[], id: string): Place | undefined {
  const at = list.indexOf(id)

  if (at < 0) return undefined

  return { position: at + 1, total: list.length, previous: list[at - 1], next: list[at + 1] }
}

/** Among its sisters when it is a sub-issue, else along the list the person came from. */
function usePlaceAmong(issue: Issue | undefined, order: string[]) {
  const { at } = useBoard()
  const sisters = useInfiniteQuery(
    { ...childrenQuery(at, issue?.parentId ?? ''), enabled: Boolean(issue?.parentId) },
    queryClient,
  )

  if (!issue) return
  const list = issue.parentId
    ? (sisters.data?.pages.flatMap((page) => page.issues.map((each) => each.id)) ?? [])
    : order

  return placeIn(list, issue.id)
}

export function IssuePage(props: IssuePageProps) {
  const { issueId, onBack, onGo } = props
  const { at, meta, canWrite, pick } = useBoard()
  const root = useRef<HTMLDivElement>(null)
  const detail = useInfiniteQuery(detailQuery(at, issueId), queryClient)
  const first = detail.data?.pages[0]
  const issue = first?.issue
  const place = usePlaceAmong(issue, props.order)
  const [mine, setMine] = useState(0)
  const gone = detail.error instanceof ProjectBridgeError && detail.error.status === 404

  usePageKeys(root, {
    back: onBack,
    step: (by) => {
      const next = by > 0 ? place?.next : place?.previous

      if (next) onGo(next)
    },
    create: props.onCreate,
    help: props.onHelp,
    pick: (property, anchor) => {
      if (issue && canWrite) pick(property, issue, anchor)
    },
    mine: () => setMine((times) => times + 1),
  })

  return (
    <div ref={root} className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        issue={issue}
        ancestors={first?.ancestors ?? []}
        place={place}
        writes={props.writes}
        sub={Boolean(issue?.parentId)}
        backTo={props.backTo}
        onBack={onBack}
        onGo={onGo}
        onOpen={(id) => props.onOpen(id, { scroll: 0, from: issue?.identifier })}
      />
      {props.notice}
      {gone ? (
        <Notice
          title={t('Issue not found')}
          text={t('It may have been removed, or your Linear account does not show it.')}
        >
          <Button size="sm" onClick={onBack}>
            {t('Back to the issues')}
          </Button>
        </Notice>
      ) : detail.data && first && meta ? (
        <IssueBody
          {...props}
          issue={first.issue}
          agentCreated={first.agentCreated}
          ancestors={first.ancestors}
          comments={byId(detail.data.pages.map((page) => page.comments.nodes))}
          history={byId(detail.data.pages.map((page) => page.history.nodes))}
          older={detail.hasNextPage}
          loadingOlder={detail.isFetchingNextPage}
          onOlder={() => void detail.fetchNextPage()}
          reread={() => detail.refetch().then((read) => read.data?.pages[0]?.issue)}
          takeMine={mine}
        />
      ) : detail.isError ? (
        <Notice
          title={t('Could not load the issue')}
          text={t('Check your connection and try again.')}
        >
          <Button size="sm" onClick={() => void detail.refetch()}>
            {t('Try again')}
          </Button>
        </Notice>
      ) : (
        <p role="status" className="m-auto text-[13px] text-tertiary">
          {t('Loading…')}
        </p>
      )}
    </div>
  )
}

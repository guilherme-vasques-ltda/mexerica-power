// The issue once read: the column that is read and written, the comment box and the values.
import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { useUpdateIssue } from '../actions'
import { useBoard } from '../context'
import { childrenQuery } from '../queries'

import { Activity } from './Activity'
import { CommentBox } from './CommentBox'
import { Properties } from './Properties'
import { SubIssues } from './SubIssues'
import { Description, Title } from './TitleAndDescription'
import { useEditable } from './useEditable'
import { useLoadedBelow } from './useLoadedBelow'
import { usePlace } from './usePlace'
import { Working } from './Working'

import type {
  Comment,
  HistoryEntry,
  IssueDetail,
  IssueRef,
} from '../../../../shared/mexerica/project-issues/model'
import type { IssuePageProps } from './IssuePage'

type Props = IssuePageProps & {
  issue: IssueDetail['issue']
  agentCreated?: boolean
  ancestors: IssueRef[]
  comments: Comment[]
  history: HistoryEntry[]
  older: boolean
  loadingOlder: boolean
  onOlder: () => void
  reread: () => Promise<IssueDetail['issue'] | undefined>
  /** Counts the presses of "assign to me". */
  takeMine: number
}

function useFields({ issue, reread }: Props) {
  const { at } = useBoard()
  const { save } = useUpdateIssue(at)
  const id = [at.teamId, at.userId, at.projectId, issue.id].join(':')
  const title = useEditable({
    id: `${id}:title`,
    current: issue.title,
    latest: () => reread().then((read) => read?.title),
    save: (text) => save({ issue, changes: { title: text.trim() }, shown: { title: text.trim() } }),
  })
  const description = useEditable({
    id: `${id}:description`,
    current: issue.description ?? '',
    latest: () => reread().then((read) => (read ? (read.description ?? '') : undefined)),
    save: (text) => save({ issue, changes: { description: text }, shown: {} }),
  })

  return { title, description }
}

export function IssueBody(props: Props) {
  const { issue, ancestors, spots, onOpen, onOpenTask, takeMine } = props
  const { at, meta, canWrite, tasks } = useBoard()
  const { update } = useUpdateIssue(at)
  const { title, description } = useFields(props)
  const [adding, setAdding] = useState(false)
  const children = useInfiniteQuery(childrenQuery(at, issue.id), queryClient)
  const scroller = usePlace(spots, issue.id, children.data !== undefined)
  const below = useLoadedBelow(at, issue.id)
  const people = meta?.teams.find((each) => each.id === issue.team.id)?.members ?? []
  const viewer = meta?.viewer
  const open = (id: string) =>
    onOpen(id, { scroll: scroller.current?.scrollTop ?? 0, row: id, from: issue.identifier })
  const taken = useRef(takeMine)

  useEffect(() => {
    if (takeMine === taken.current || !canWrite || !viewer) return
    taken.current = takeMine
    update({ issue, changes: { assigneeId: viewer.id }, shown: { assignee: viewer } })
  })

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          ref={scroller}
          className="min-h-0 flex-1 overflow-auto px-8 pb-7 pt-6 scrollbar-thin max-[1150px]:px-5"
        >
          <div className="mx-auto max-w-[780px]">
            <Title field={title} readOnly={!canWrite} />
            <Working
              issue={issue}
              below={below}
              writes={props.writes}
              onOpenTask={onOpenTask}
              onOpen={open}
            />
            <Description
              field={description}
              readOnly={!canWrite}
              people={people}
              teamId={at.teamId}
            />
            <SubIssues
              issue={issue}
              excluded={[issue.id, ...ancestors.map((each) => each.id)]}
              adding={adding}
              onAdding={setAdding}
              onOpen={open}
              onOpenTask={onOpenTask}
            />
            <Activity
              data={{
                issue,
                agentCreated: props.agentCreated,
                comments: props.comments,
                history: props.history,
                tasks: tasks.get(issue.id) ?? [],
                more: props.older,
              }}
              people={people}
              older={props.older}
              loadingOlder={props.loadingOlder}
              onOlder={props.onOlder}
              onOpenTask={onOpenTask}
            />
          </div>
        </div>
        {canWrite && (
          <div className="shrink-0 border-t border-line-control px-8 pb-3.5 pt-2 max-[1150px]:px-5">
            <div className="mx-auto max-w-[780px]">
              <CommentBox
                issueId={issue.id}
                people={people}
                placeholder={t('Write a comment. @ mentions someone.')}
                send={t('Comment|verb')}
              />
            </div>
          </div>
        )}
      </div>
      <Properties
        issue={issue}
        onDue={(dueDate) => update({ issue, changes: { dueDate }, shown: { dueDate } })}
      />
    </div>
  )
}

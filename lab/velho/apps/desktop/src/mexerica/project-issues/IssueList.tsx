import { ChevronRight, Plus } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { useBoard } from './context'
import { priorityName } from './copy'
import { IssueRow } from './IssueRow'
import { PersonMark, PriorityMark } from './marks'
import { IssueStateMark } from './parts'

import type { Group } from './model'

function GroupTitle({ group }: { group: Group }) {
  const { meta } = useBoard()

  if (group.state) {
    const team = meta?.teams.find((each) => each.id === group.teamId)

    return (
      <>
        <IssueStateMark issue={{ state: group.state, team: team ?? group.issues[0]!.team }} />
        <span className="truncate">{group.state.name}</span>
        {team && (meta?.teams.length ?? 0) > 1 && (
          <span className="font-normal text-tertiary">{team.name}</span>
        )}
      </>
    )
  }
  if (group.priority !== undefined)
    return (
      <>
        <PriorityMark priority={group.priority} />
        <span>{priorityName(group.priority)}</span>
      </>
    )
  if (group.person !== undefined)
    return (
      <>
        <PersonMark person={group.person} />
        <span className="truncate">{group.person?.name ?? t('No assignee')}</span>
      </>
    )

  return <span className="truncate">{group.project?.name ?? t('No project')}</span>
}

export function IssueList({
  groups,
  closed,
  more,
  onFold,
  onCreate,
}: {
  groups: Group[]
  closed: ReadonlySet<string>
  /** More pages exist, so counts are of what is loaded. */
  more: boolean
  onFold: (key: string) => void
  onCreate?: (group: Group) => void
}) {
  return (
    <div className="mx-[var(--issues-edge,0px)] @container/issues">
      {groups.map((group) => (
        <section key={group.key}>
          <div className="sticky top-0 z-10 flex min-h-9 items-center gap-2 bg-surface-panel pe-3.5 ps-2 text-[13px]">
            <button
              type="button"
              aria-expanded={!closed.has(group.key)}
              onClick={() => onFold(group.key)}
              className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 text-start font-semibold text-main outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
            >
              <ChevronRight
                className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${closed.has(group.key) ? 'rtl:rotate-180' : 'rotate-90'}`}
                aria-hidden
              />
              <GroupTitle group={group} />
              <span className="font-normal tabular-nums text-tertiary">
                {group.issues.length}
                {more ? '+' : ''}
              </span>
            </button>
            {onCreate && (
              <IconButton
                label={t('Create issue in this group')}
                icon={<Plus aria-hidden />}
                onClick={() => onCreate(group)}
              />
            )}
          </div>
          {!closed.has(group.key) && (
            <ul>
              {group.issues.map((issue) => (
                <IssueRow key={issue.id} issue={issue} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}

// The pieces a row and a card share.
import { ChevronDown, CircleAlert, LoaderCircle } from 'lucide-react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { useBoard } from './context'
import { priorityName, taskWord } from './copy'
import { PersonMark, PriorityMark, ProgressRing, StateMark } from './marks'
import { stateFill } from './model'

import type { Property } from './context'
import type { Issue } from '../../../shared/mexerica/project-issues/model'
import type { ReactNode } from 'react'

export function IssueStateMark({ issue }: { issue: Pick<Issue, 'state' | 'team'> }) {
  const { meta } = useBoard()
  const team = meta?.teams.find((each) => each.id === issue.team.id)

  return (
    <StateMark
      type={issue.state.type}
      color={issue.state.color}
      fill={stateFill(issue.state, team)}
    />
  )
}

function PropertyButton({
  property,
  issue,
  label,
  children,
}: {
  property: Property
  issue: Issue
  label: string
  children: ReactNode
}) {
  const { canWrite, pick } = useBoard()

  return (
    <button
      type="button"
      data-pick={property}
      aria-label={label}
      aria-haspopup="listbox"
      title={label}
      disabled={!canWrite}
      onClick={(event) => pick(property, issue, event.currentTarget)}
      className="inline-grid h-8 w-7 shrink-0 place-items-center text-secondary outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus enabled:cursor-pointer enabled:hover:text-primary"
    >
      {children}
    </button>
  )
}

export const PriorityButton = ({ issue }: { issue: Issue }) => (
  <PropertyButton
    property="priority"
    issue={issue}
    label={t('Priority: {name}', { name: priorityName(issue.priority) })}
  >
    <PriorityMark priority={issue.priority} />
  </PropertyButton>
)

export const StateButton = ({ issue }: { issue: Issue }) => (
  <PropertyButton
    property="state"
    issue={issue}
    label={t('Status: {name}', { name: issue.state.name })}
  >
    <IssueStateMark issue={issue} />
  </PropertyButton>
)

export const AssigneeButton = ({ issue }: { issue: Issue }) => (
  <PropertyButton
    property="assignee"
    issue={issue}
    label={
      issue.assignee ? t('Assignee: {name}', { name: issue.assignee.name }) : t('Assignee: nobody')
    }
  >
    <PersonMark person={issue.assignee} />
  </PropertyButton>
)

/** The latest Task on an issue: its Agent and how it is going. */
export function TaskBadge({ issueId }: { issueId: string }) {
  const { tasks, bots, running } = useBoard()
  const task = tasks.get(issueId)?.[0]

  if (!task) return null
  const live = running.has(task.sessionId)

  return (
    <span
      title={`${task.bot?.name ?? task.title}: ${taskWord(task.status, live)}`}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] ${live ? 'font-semibold text-status-success' : 'text-secondary'}`}
    >
      {task.bot && (
        <AgentAvatar agentId={task.bot.id} {...bots.get(task.bot.id)} size={18} showBadge={false} />
      )}
      {taskWord(task.status, live)}
    </span>
  )
}

/** Whether Linear is being brought up to date for this issue, and trying again when it failed. */
export function SyncBadge({ issueId }: { issueId: string }) {
  const { tasks, saving, retry } = useBoard()
  const onIssue = tasks.get(issueId) ?? []
  const failed = onIssue.find((task) => task.sync === 'failed')

  if (failed)
    return failed.own ? (
      <Button variant="ghost" size="xs" onClick={() => retry(failed.sessionId)}>
        <CircleAlert className="h-3.5 w-3.5 text-status-danger" aria-hidden />
        {t('Try again')}
      </Button>
    ) : (
      <span role="img" aria-label={t('Linear was not updated')} title={t('Linear was not updated')}>
        <CircleAlert className="h-4 w-4 text-status-danger" aria-hidden />
      </span>
    )
  if (!saving.has(issueId) && !onIssue.some((task) => task.sync === 'pending')) return null

  return (
    <span role="status" aria-label={t('Updating Linear')} title={t('Updating Linear')}>
      <LoaderCircle
        className="h-3.5 w-3.5 animate-spin text-tertiary motion-reduce:animate-none"
        aria-hidden
      />
    </span>
  )
}

export function SubIssuePill({ issue, place }: { issue: Issue; place: 'list' | 'board' }) {
  const { expanded, toggle } = useBoard()
  const { done, total, more } = issue.subIssues
  const key = `${place}:${issue.id}`

  if (!more && !total) return null
  const known = done !== null && total !== null

  return (
    <Button
      variant="secondary"
      size="xs"
      aria-expanded={expanded.has(key)}
      aria-label={
        known
          ? t('{done} of {total} sub-issues done', { done, total })
          : t('Sub-issues of {id}', { id: issue.identifier })
      }
      onClick={() => toggle(key)}
      className="mx-1.5 shrink-0 gap-1.5 rounded-full font-normal text-secondary"
    >
      {known && <ProgressRing done={done} total={total} />}
      {known ? t('{done} of {total}', { done, total }) : t('Sub-issues')}
      <ChevronDown className={`h-3 w-3 ${expanded.has(key) ? 'rotate-180' : ''}`} aria-hidden />
    </Button>
  )
}

// The values of the issue, each changed where it is read.
import { Box, Clock, RefreshCw, Tag } from 'lucide-react'
import { useRef } from 'react'

import { t } from '../../../i18n'
import { useBoard } from '../context'
import { cycleName, dayText, isOverdue, priorityName } from '../copy'
import { LabelPill, PersonMark, PriorityMark } from '../marks'
import { isDone } from '../model'
import { IssueStateMark } from '../parts'

import type { Issue } from '../../../../shared/mexerica/project-issues/model'
import type { Property } from '../context'
import type { ReactNode } from 'react'

function Value({
  property,
  issue,
  label,
  empty,
  children,
}: {
  property: Property
  issue: Issue
  label: string
  empty?: boolean
  children: ReactNode
}) {
  const { canWrite, pick } = useBoard()

  return (
    <button
      type="button"
      data-pick={property}
      aria-label={label}
      aria-haspopup="listbox"
      disabled={!canWrite}
      onClick={(event) => pick(property, issue, event.currentTarget)}
      className={`flex min-h-8 w-full items-center gap-2 rounded-lg px-2 text-start text-[13px] outline-none focus-visible:ring-1 focus-visible:ring-line-focus enabled:cursor-pointer enabled:hover:bg-state-hover ${empty ? 'text-tertiary' : 'text-main'}`}
    >
      {children}
    </button>
  )
}

const Heading = ({ children }: { children: ReactNode }) => (
  <h2 className="mb-1 px-2 text-[12px] font-semibold text-tertiary">{children}</h2>
)

/** Never seen nor focused: it only says where the calendar opens. */
const calendarAnchor = 'pointer-events-none absolute bottom-0 start-2 h-0 w-0 opacity-0'

function DueDate({ issue, onDue }: { issue: Issue; onDue: (date: string | null) => void }) {
  const { canWrite } = useBoard()
  const field = useRef<HTMLInputElement>(null)
  const late = issue.dueDate && !isDone(issue.state.type) && isOverdue(issue.dueDate)

  if (!issue.dueDate && !canWrite) return null

  const tone = late ? 'text-status-danger' : issue.dueDate ? 'text-main' : 'text-tertiary'

  return (
    <section className="relative">
      <Heading>{t('Due date')}</Heading>
      <button
        type="button"
        disabled={!canWrite}
        onClick={() => field.current?.showPicker()}
        className={`flex min-h-8 w-full items-center gap-2 rounded-lg px-2 text-start text-[13px] outline-none focus-visible:ring-1 focus-visible:ring-line-focus enabled:cursor-pointer enabled:hover:bg-state-hover ${tone}`}
      >
        <Clock className="h-4 w-4 shrink-0" aria-hidden />
        <span className="sr-only">{t('Due date')}</span>
        {issue.dueDate ? dayText(issue.dueDate) : t('Add date')}
        {late && <span className="sr-only">{t('Overdue')}</span>}
      </button>
      {/* Only the system's calendar is shown, never the field's own text. */}
      <input
        ref={field}
        type="date"
        tabIndex={-1}
        aria-hidden
        value={issue.dueDate ?? ''}
        onChange={(event) => onDue(event.target.value || null)}
        className={calendarAnchor}
      />
    </section>
  )
}

export function Properties({
  issue,
  onDue,
}: {
  issue: Issue
  onDue: (date: string | null) => void
}) {
  const icon = 'h-4 w-4 shrink-0'

  return (
    <aside
      aria-label={t('Properties')}
      className="w-[232px] shrink-0 space-y-4 overflow-auto border-s border-line-control px-3 py-4 scrollbar-thin max-[1150px]:w-[196px]"
    >
      <section>
        <Heading>{t('Properties')}</Heading>
        <Value
          property="state"
          issue={issue}
          label={t('Status: {name}', { name: issue.state.name })}
        >
          <IssueStateMark issue={issue} />
          <span className="truncate">{issue.state.name}</span>
        </Value>
        <Value
          property="priority"
          issue={issue}
          empty={!issue.priority}
          label={t('Priority: {name}', { name: priorityName(issue.priority) })}
        >
          <PriorityMark priority={issue.priority} />
          <span className="truncate">{priorityName(issue.priority)}</span>
        </Value>
        <Value
          property="assignee"
          issue={issue}
          empty={!issue.assignee}
          label={
            issue.assignee
              ? t('Assignee: {name}', { name: issue.assignee.name })
              : t('Assignee: nobody')
          }
        >
          <PersonMark person={issue.assignee} />
          <span className="truncate">{issue.assignee?.name ?? t('No assignee')}</span>
        </Value>
      </section>
      <section>
        <Heading>{t('Labels')}</Heading>
        <Value property="labels" issue={issue} empty={!issue.labels.length} label={t('Labels')}>
          {issue.labels.length ? (
            <span className="flex flex-wrap gap-1 py-1">
              {issue.labels.map((label) => (
                <LabelPill key={label.id} label={label} />
              ))}
            </span>
          ) : (
            <>
              <Tag className={icon} aria-hidden />
              {t('Add label')}
            </>
          )}
        </Value>
      </section>
      <section>
        <Heading>{t('Cycle')}</Heading>
        <Value property="cycle" issue={issue} empty={!issue.cycle} label={t('Cycle')}>
          <RefreshCw className={icon} aria-hidden />
          <span className="py-1">{issue.cycle ? cycleName(issue.cycle) : t('No cycle')}</span>
        </Value>
      </section>
      <section>
        <Heading>{t('Linear project')}</Heading>
        <Value property="project" issue={issue} empty={!issue.project} label={t('Linear project')}>
          <Box className={icon} aria-hidden />
          <span className="truncate">{issue.project?.name ?? t('No project')}</span>
        </Value>
      </section>
      <DueDate issue={issue} onDue={onDue} />
    </aside>
  )
}

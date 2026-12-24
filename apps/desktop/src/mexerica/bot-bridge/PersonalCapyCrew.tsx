import clsx from 'clsx'
import { Archive, Check, ChevronRight, Circle } from 'lucide-react'
import { useEffect, useState } from 'react'

import { StatusDot } from '../../components/ui/status-dot'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { statusText, useCapy, useCapyPages } from './personal-capy-queries'
import { CapyAvatar, PageActions, QueryState } from './PersonalCapyStates'

import type { CapyTarget } from '../../../shared/mexerica/personal-capy-contract'
import type { StatusDotTone } from '../../components/ui/status-dot'
import type { Captain, Front, Scope, Status } from './personal-capy-queries'
import type { ReactNode } from 'react'

const dotTones: Partial<Record<Status, StatusDotTone>> = {
  working: 'running',
  waiting: 'warning',
  failed: 'danger',
}
const quietIcons: Partial<Record<Status, typeof Circle>> = {
  idle: Circle,
  done: Check,
  archived: Archive,
}

/** The state at the end of a row: a colored dot when it asks for attention, else a quiet icon. */
function StatusMark({ status }: { status: Status }) {
  const tone = dotTones[status]
  const Icon = quietIcons[status] ?? Circle

  return (
    <span className="flex size-4 shrink-0 items-center justify-center">
      {tone ? (
        <StatusDot tone={tone} label={statusText(status)} />
      ) : (
        <span role="img" aria-label={statusText(status)} className="flex text-tertiary">
          <Icon className={status === 'idle' ? 'size-2' : 'size-3'} aria-hidden />
        </span>
      )}
    </span>
  )
}

const rowClass = 'flex h-7 w-full min-w-0 items-center gap-1.5 rounded px-1 text-start'
// The whole title and the state in words, for a pointer or the keyboard; the row only clips it.
const hint = (title: string, status: Status) => `${title} · ${statusText(status)}`

/**
 * One line that opens what is under it. `expandable` is unknown until the children were read;
 * the arrow then only shows on hover and focus, and never once there is nothing under the row.
 */
function Disclosure({
  title,
  status,
  lead,
  expandable,
  children,
}: {
  title: string
  status: Status
  lead?: ReactNode
  expandable?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)

  return (
    <div>
      <Tooltip
        content={<bdi className="wrap-anywhere">{hint(title, status)}</bdi>}
        trigger={
          <button
            type="button"
            aria-expanded={open}
            className={`group/row ${rowClass} text-[13px] text-main hover:bg-state-hover`}
            onClick={() => setOpen(!open)}
          />
        }
      >
        <span className="flex size-3.5 shrink-0 items-center justify-center">
          {expandable !== false && (
            <ChevronRight
              data-expand=""
              className={clsx(
                'size-3.5 text-tertiary',
                open && 'rotate-90',
                !expandable &&
                  !open &&
                  'opacity-0 group-hover/row:opacity-100 group-focus-visible/row:opacity-100',
              )}
              aria-hidden
            />
          )}
        </span>
        {lead}
        <bdi className="min-w-0 flex-1 truncate">{title}</bdi>
        <StatusMark status={status} />
      </Tooltip>
      {open && <div className="ms-2.5 border-s border-line-control ps-2">{children}</div>}
    </div>
  )
}

export function CapyCrew({
  scope,
  captain,
  revision,
}: {
  scope: Scope
  captain: Captain
  revision: string
}) {
  return (
    <Disclosure
      title={captain.name || 'Capy'}
      status={captain.status}
      lead={<CapyAvatar face={captain.face} />}
      expandable
    >
      <CrewList
        scope={scope}
        target={{ captain: captain.id, projectId: captain.projectId, revision }}
      />
    </Disclosure>
  )
}

type CrewProps = { scope: Scope; target: CapyTarget }

function CrewList({ scope, target }: CrewProps) {
  const crew = useCapy<{ items: Front[]; more: boolean }>(scope, {
    kind: 'capy-crew',
    ...target,
  })

  if (!crew.isSuccess) return <QueryState query={crew} />

  return (
    <>
      {!crew.data.items.length && (
        <p className="py-2 text-[12px] text-secondary">{t('No tasks to show.')}</p>
      )}
      {crew.data.items.map((front) => (
        <Task key={front.id} scope={scope} target={target} front={front} />
      ))}
      {crew.data.more && (
        <p className="text-[12px] text-secondary">{t('Continue in Capy to see all tasks.')}</p>
      )}
    </>
  )
}

function Task({ scope, target, front }: CrewProps & { front: Front }) {
  // The crew list does not count subagents, and reading them ahead would cost a query per row.
  const [expandable, setExpandable] = useState<boolean>()

  return (
    <Disclosure
      title={front.title || t('Untitled task')}
      status={front.status}
      expandable={expandable}
    >
      <Subagents scope={scope} target={target} thread={front.id} found={setExpandable} />
    </Disclosure>
  )
}

function Subagents({
  scope,
  target,
  thread,
  found,
}: CrewProps & { thread: string; found: (any: boolean) => void }) {
  const pages = useCapyPages()
  const agents = useCapy<{ items: (Front & { path: string })[]; cursor: string | null }>(scope, {
    kind: 'capy-subagents',
    ...target,
    thread,
    after: pages.cursor,
  })
  // Only the first page, with nothing after it, can say the task has no subagents.
  const any =
    agents.isSuccess && !pages.cursor
      ? agents.data.items.length > 0 || agents.data.cursor !== null
      : undefined

  useEffect(() => {
    if (any !== undefined) found(any)
  }, [any, found])

  return (
    <>
      {!agents.isSuccess ? (
        <QueryState query={agents} />
      ) : (
        <>
          {!agents.data.items.length && (
            <p className="py-2 text-[12px] text-secondary">{t('No tasks to show.')}</p>
          )}
          <ul aria-label={t('Subagents')}>
            {agents.data.items.map((agent) => (
              <li key={agent.id}>
                <Tooltip
                  content={
                    <bdi className="wrap-anywhere">
                      {hint(agent.title || t('Untitled task'), agent.status)}
                    </bdi>
                  }
                  trigger={
                    <div tabIndex={0} className={`${rowClass} text-[12px] text-secondary`} />
                  }
                >
                  <bdi dir="ltr" className="shrink-0 text-tertiary">
                    {agent.path}
                  </bdi>
                  <bdi className="min-w-0 flex-1 truncate">{agent.title || t('Untitled task')}</bdi>
                  <StatusMark status={agent.status} />
                </Tooltip>
              </li>
            ))}
          </ul>
        </>
      )}
      <PageActions pages={pages} next={agents.isSuccess ? agents.data.cursor : null} />
    </>
  )
}

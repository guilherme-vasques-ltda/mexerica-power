import clsx from 'clsx'
import { Archive, Check, ChevronRight, Circle, CircleAlert, Clock3, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { useCapyHealth } from './personal-capy-health'
import { captainNeedsYou, rowMark } from './personal-capy-needs-you'
import { statusText, useCapy, useCapyPages } from './personal-capy-queries'
import { NeedsYouMark } from './PersonalCapyNeedsYou'
import { CapyAvatar, PageActions, QueryState } from './PersonalCapyStates'

import type { CapyTarget } from '../../../shared/mexerica/personal-capy-contract'
import type { CapyHealth } from './personal-capy-health'
import type { RowMark } from './personal-capy-needs-you'
import type { Captain, Front, Scope, Status } from './personal-capy-queries'
import type { ReactNode } from 'react'

// One shape per state, the sidebar's where it has one, so color is never the only sign.
const stateMarks: Partial<Record<Status, { Icon: typeof Circle; className: string }>> = {
  working: { Icon: Loader2, className: 'size-3.5 animate-spin motion-reduce:animate-none' },
  waiting: { Icon: Clock3, className: 'size-3.5' },
  failed: { Icon: CircleAlert, className: 'size-3.5' },
  done: { Icon: Check, className: 'size-3' },
  archived: { Icon: Archive, className: 'size-3' },
}
const idleMark = { Icon: Circle, className: 'size-2' }

function StatusMark({ status }: { status: Status }) {
  const { Icon, className } = stateMarks[status] ?? idleMark

  return (
    <span
      role="img"
      aria-label={statusText(status)}
      className="flex size-4 shrink-0 items-center justify-center text-tertiary"
    >
      <Icon className={className} aria-hidden />
    </span>
  )
}

const rowClass = 'flex h-7 w-full min-w-0 items-center gap-1.5 rounded px-1 text-start'
// The whole title and the state in words, for a pointer or the keyboard; the row only clips it.
const hint = (title: string, status: Status, needs?: string) =>
  [title, statusText(status), needs].filter(Boolean).join(' · ')

/**
 * One line that opens what is under it. `expandable` is unknown until the children were read;
 * the arrow then only shows on hover and focus, and never once there is nothing under the row.
 */
function Disclosure({
  title,
  status,
  lead,
  mark,
  expandable,
  children,
}: {
  title: string
  status: Status
  /** Takes the place of the state mark when the person has to act. */
  mark?: RowMark
  lead?: ReactNode
  expandable?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)

  return (
    <div>
      <Tooltip
        content={<bdi className="wrap-anywhere">{hint(title, status, mark?.hint)}</bdi>}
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
        {mark ? (
          <NeedsYouMark {...mark} label={`${mark.label} · ${statusText(status)}`} />
        ) : (
          <StatusMark status={status} />
        )}
      </Tooltip>
      {open && <div className="ms-2.5 border-s border-line-control ps-2">{children}</div>}
    </div>
  )
}

export function CapyCrew({
  scope,
  captain,
  revision,
  health,
}: {
  scope: Scope
  captain: Captain
  revision: string
  /** Of the read the captain came from. */
  health: CapyHealth
}) {
  return (
    <Disclosure
      title={captain.name || 'Capy'}
      status={captain.status}
      mark={rowMark(captainNeedsYou(captain), health)}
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
  const op = { kind: 'capy-crew', ...target } as const
  const crew = useCapy<{ items: Front[]; more: boolean }>(scope, op)
  const health = useCapyHealth(scope, op)

  if (!crew.isSuccess) return <QueryState query={crew} scope={scope} op={op} />

  return (
    <>
      {!crew.data.items.length && (
        <p className="py-2 text-[12px] text-secondary">{t('No tasks to show.')}</p>
      )}
      {crew.data.items.map((front) => (
        <Task key={front.id} scope={scope} target={target} front={front} health={health} />
      ))}
      {crew.data.more && (
        <p className="text-[12px] text-secondary">{t('Continue in Capy to see all tasks.')}</p>
      )}
    </>
  )
}

function Task({ scope, target, front, health }: CrewProps & { front: Front; health: CapyHealth }) {
  // The crew list does not count subagents, and reading them ahead would cost a query per row.
  const [expandable, setExpandable] = useState<boolean>()

  return (
    <Disclosure
      title={front.title || t('Untitled task')}
      status={front.status}
      mark={rowMark(front.needsYou ? t('Needs you') : undefined, health)}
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
  const op = { kind: 'capy-subagents', ...target, thread, after: pages.cursor } as const
  const agents = useCapy<{ items: (Front & { path: string })[]; cursor: string | null }>(scope, op)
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
        <QueryState query={agents} scope={scope} op={op} />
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

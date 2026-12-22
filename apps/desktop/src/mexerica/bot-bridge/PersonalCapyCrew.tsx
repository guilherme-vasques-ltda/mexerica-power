import { useState } from 'react'

import { t } from '../../i18n'

import { statusText, useCapy, useCapyPages } from './personal-capy-queries'
import { PageActions, QueryState } from './PersonalCapyStates'

import type { CapyTarget } from '../../../shared/mexerica/personal-capy-contract'
import type { Captain, Front, Scope, Status } from './personal-capy-queries'
import type { ReactNode } from 'react'

function Disclosure({
  title,
  status,
  children,
}: {
  title: string
  status: Status
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer rounded px-2 py-1.5 text-[13px] text-main hover:bg-state-hover">
        <bdi className="wrap-anywhere">{title}</bdi>
        <span className="ms-2 text-[11px] text-secondary">{statusText(status)}</span>
      </summary>
      {open && <div className="ms-2 border-s border-line-control ps-2">{children}</div>}
    </details>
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
    <Disclosure title={captain.name || 'Capy'} status={captain.status}>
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
        <Disclosure key={front.id} title={front.title || t('Untitled task')} status={front.status}>
          <Subagents scope={scope} target={target} thread={front.id} />
        </Disclosure>
      ))}
      {crew.data.more && (
        <p className="text-[12px] text-secondary">{t('Continue in Capy to see all tasks.')}</p>
      )}
    </>
  )
}

function Subagents({ scope, target, thread }: CrewProps & { thread: string }) {
  const pages = useCapyPages()
  const agents = useCapy<{ items: (Front & { path: string })[]; cursor: string | null }>(scope, {
    kind: 'capy-subagents',
    ...target,
    thread,
    after: pages.cursor,
  })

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
              <li key={agent.id} className="wrap-anywhere py-1 text-[12px] text-secondary">
                <bdi dir="ltr">{agent.path}</bdi> · <bdi>{agent.title || t('Untitled task')}</bdi> ·{' '}
                {statusText(agent.status)}
              </li>
            ))}
          </ul>
        </>
      )}
      <PageActions pages={pages} next={agents.isSuccess ? agents.data.cursor : null} />
    </>
  )
}

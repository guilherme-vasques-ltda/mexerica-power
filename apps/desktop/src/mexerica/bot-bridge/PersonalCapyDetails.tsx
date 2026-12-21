import { useState } from 'react'

import { t } from '../../i18n'

import { PageActions, QueryState, statusText, useCapy } from './personal-capy-queries'

import type { Captain, Front, History, Scope, Status } from './personal-capy-queries'
import type { ReactNode } from 'react'

export function CapyHistory({
  scope,
  captain,
  revision,
}: {
  scope: Scope
  captain: Captain
  revision: string
}) {
  const [after, setAfter] = useState<string>()
  const history = useCapy<History>(scope, {
    kind: 'capy-history',
    revision,
    captain: captain.id,
    after,
  })
  return (
    <div className="space-y-3 px-5 pb-5 text-[13px]">
      <p className="text-secondary">
        Capy · {t('Read only')} ·{' '}
        {statusText(history.isSuccess ? history.data.captain.status : captain.status)}
      </p>
      <p className="text-secondary">{t('Continue in Capy to send messages.')}</p>
      {!history.isSuccess ? (
        <QueryState query={history} />
      ) : (
        <>
          <p className="text-secondary">{t('Older history is shown first.')}</p>
          {history.data.items.length === 0 && (
            <p className="text-secondary">{t('No messages yet')}</p>
          )}
          <ol className="space-y-3">
            {history.data.items.map((message) => (
              <li
                key={message.id}
                className={
                  message.source === 'user'
                    ? 'user-message-bubble ms-auto w-fit max-w-full px-3 py-2'
                    : 'py-2'
                }
              >
                <div dir="auto" className="text-[12px] font-medium text-secondary">
                  {message.source === 'assistant' ? captain.name : message.author || t('Unknown')}
                </div>
                <p dir="auto" className="selectable whitespace-pre-wrap wrap-anywhere text-main">
                  {message.text}
                </p>
              </li>
            ))}
          </ol>
          <PageActions active={after} next={history.data.cursor} move={setAfter} />
        </>
      )}
    </div>
  )
}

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
        <span dir="auto" className="wrap-anywhere">
          {title}
        </span>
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
      <CrewList scope={scope} captain={captain.id} revision={revision} />
    </Disclosure>
  )
}

function CrewList({
  scope,
  captain,
  revision,
}: {
  scope: Scope
  captain: string
  revision: string
}) {
  const crew = useCapy<{ items: Front[]; more: boolean }>(scope, {
    kind: 'capy-crew',
    revision,
    captain,
  })
  if (!crew.isSuccess) return <QueryState query={crew} />
  return (
    <>
      {crew.data.items.length === 0 && (
        <p className="py-2 text-[12px] text-secondary">{t('No tasks to show.')}</p>
      )}
      {crew.data.items.map((front) => (
        <Disclosure key={front.id} title={front.title || t('Untitled task')} status={front.status}>
          <Subagents scope={scope} revision={revision} captain={captain} front={front.id} />
        </Disclosure>
      ))}
      {crew.data.more && (
        <p className="text-[12px] text-secondary">{t('Continue in Capy to see all tasks.')}</p>
      )}
    </>
  )
}

function Subagents({
  scope,
  revision,
  captain,
  front,
}: {
  scope: Scope
  revision: string
  captain: string
  front: string
}) {
  const [after, setAfter] = useState<string>()
  const agents = useCapy<{ items: (Front & { path: string })[]; cursor: string | null }>(scope, {
    kind: 'capy-subagents',
    revision,
    captain,
    thread: front,
    after,
  })
  if (!agents.isSuccess) return <QueryState query={agents} />
  return (
    <>
      {agents.data.items.length === 0 && (
        <p className="py-2 text-[12px] text-secondary">{t('No tasks to show.')}</p>
      )}
      <ul>
        {agents.data.items.map((agent) => (
          <li key={agent.id} className="wrap-anywhere py-1 text-[12px] text-secondary">
            <span dir="ltr">{agent.path}</span> ·{' '}
            <span dir="auto">{agent.title || t('Untitled task')}</span> · {statusText(agent.status)}
          </li>
        ))}
      </ul>
      <PageActions active={after} next={agents.data.cursor} move={setAfter} />
    </>
  )
}

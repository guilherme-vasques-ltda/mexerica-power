import { RefreshCw } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { useSharedTaskBoard } from './board'
import { closed, date, status } from './presentation'
import { TaskDetail } from './TaskDetail'
import { CreateTask } from './TaskEditor'
import { useSharedTaskCapability, useSharedTaskScope } from './useSharedTasks'

import type { BoardRequest } from './board'
import type { SharedTask, TaskScope, TaskSide } from './contract'

function TaskLists({
  items,
  write,
  teamName,
  request,
}: {
  items: SharedTask[]
  write: boolean
  teamName: string
  request: BoardRequest
}) {
  const [side, setSide] = useState<TaskSide>('received')
  const [archived, setArchived] = useState(false)
  const [create, setCreate] = useState(false)
  const [selected, setSelected] = useState<string>()
  const [message, setMessage] = useState('')
  const item = items.find((candidate) => candidate.id === selected)
  const shown = items.filter(
    (candidate) => candidate.side === side && closed(candidate) === archived,
  )
  const count = (tab: TaskSide) =>
    items.filter((candidate) => candidate.side === tab && candidate.unseen).length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(['received', 'sent'] as const).map((tab) => (
          <Button
            key={tab}
            variant={side === tab ? 'secondary' : 'ghost'}
            aria-pressed={side === tab}
            onClick={() => {
              setSide(tab)
              setSelected(undefined)
              setMessage('')
            }}
          >
            {tab === 'received' ? t('Assigned to me') : t('Assigned by me')}
            {count(tab) > 0 && <span aria-label={t('New updates')}>· {count(tab)}</span>}
          </Button>
        ))}
        <label className="flex items-center gap-2 px-1 text-sm">
          <input
            type="checkbox"
            checked={archived}
            onChange={(event) => {
              setArchived(event.target.checked)
              setSelected(undefined)
            }}
          />
          {t('Closed tasks')}
          {items.some(
            (candidate) => candidate.side === side && candidate.unseen && closed(candidate),
          ) && <span className="text-secondary">({t('New updates')})</span>}
        </label>
        {write && (
          <Button className="ml-auto" onClick={() => setCreate(true)}>
            {t('New shared task')}
          </Button>
        )}
      </div>
      {message && items.length > 0 && <p role="status">{message}</p>}
      {item ? (
        <TaskDetail
          key={`${item.id}:${item.revision}:${write}`}
          item={item}
          write={write}
          request={request}
          back={() => setSelected(undefined)}
          report={setMessage}
        />
      ) : (
        <>
          {shown.length === 0 ? (
            <p className="text-secondary">{t('No shared tasks here.')}</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {shown.map((candidate) => (
                <li key={candidate.id}>
                  <button
                    type="button"
                    className="flex w-full flex-wrap items-center gap-x-3 px-4 py-3 text-left hover:bg-surface"
                    onClick={() => {
                      setSelected(candidate.id)
                      setMessage('')
                    }}
                  >
                    <span className="min-w-0 flex-1 break-words font-medium">
                      {candidate.title}
                    </span>
                    <span className="text-sm text-secondary">
                      {status(candidate)} · {date(candidate.updatedAt)}
                    </span>
                    {candidate.unseen && <span className="text-sm">{t('New update')}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {write && create && (
        <CreateTask
          request={request}
          teamName={teamName}
          close={() => setCreate(false)}
          saved={() => {
            setCreate(false)
            setSide('sent')
            setArchived(false)
            setSelected(undefined)
            setMessage(t('Task assigned. See Assigned by me.'))
          }}
        />
      )}
    </div>
  )
}

function SharedTaskBoard({
  scope,
  write,
  teamName,
}: {
  scope: TaskScope
  write: boolean
  teamName: string
}) {
  const { board, refresh, request } = useSharedTaskBoard(scope)

  return (
    <section className="mx-auto w-full max-w-4xl space-y-5 px-6 py-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{t('Shared tasks')}</h1>
          <p className="text-sm text-secondary">{teamName}</p>
        </div>
        <Button variant="secondary" onClick={() => void refresh()}>
          <RefreshCw aria-hidden className="size-4" />
          {t('Refresh')}
        </Button>
      </header>
      {board.phase === 'ready' ? (
        <TaskLists
          key={String(write)}
          items={board.items}
          write={write}
          teamName={teamName}
          request={request}
        />
      ) : (
        <p role="status" className="text-secondary">
          {
            {
              loading: t('Loading…'),
              offline: t('Reconnect to view shared tasks.'),
              unavailable: t('Shared tasks are unavailable.'),
            }[board.phase]
          }
        </p>
      )}
    </section>
  )
}

export function SharedTasksPage({ teamId }: { teamId: string }) {
  const scope = useSharedTaskScope(teamId)
  const capability = useSharedTaskCapability(scope, true)

  return scope && capability.data ? (
    <SharedTaskBoard key={JSON.stringify(scope)} scope={scope} {...capability.data} />
  ) : (
    <p role="status" className="p-6 text-secondary">
      {t('Shared tasks are unavailable.')}
    </p>
  )
}

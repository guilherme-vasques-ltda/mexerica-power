// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MoreHorizontal, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../../components/ui/menu'
import { sky } from '../copy.ts'

import { problemText } from './saved-copy.ts'
import { SavedEditor } from './SavedEditor'
import { lineOf } from './step-line.ts'
import { useSaved } from './useSaved.ts'

import type { ReactNode } from 'react'
import type { SkybergaSavedBridge } from '../../../../shared/mexerica/skyberga-saved/messages.ts'
import type { SavedRequest, SavedState } from '../../../../shared/mexerica/skyberga-saved/types.ts'

const BOX = 'rounded-xl border border-line-control/60 bg-surface/40'

/** The request the card under the bar is about, for "Edit request" there. */
function requestOn({ card, list }: SavedState): SavedRequest | null {
  const id = card && 'request' in card ? card.request.id : null

  return list.find((one) => one.id === id) ?? null
}

function Row({
  request,
  on,
  onRun,
  onEdit,
  onRemove,
}: {
  request: SavedRequest
  on: boolean
  onRun: () => void
  onEdit: () => void
  onRemove: () => void
}) {
  const { name, steps } = request
  const about = (action: string) => `${action}: ${name}`

  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div dir="auto" className="break-words text-[13px] text-main">
          {name}
        </div>
        <div dir="auto" className="mt-0.5 truncate text-[12px] text-tertiary">
          {lineOf(steps)}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <IconButton
          label={about(sky('Do it now'))}
          icon={<Play />}
          disabled={!on}
          onClick={onRun}
        />
        <Menu modal={false}>
          <MenuTrigger
            render={<IconButton label={about(sky('More options'))} icon={<MoreHorizontal />} />}
          />
          <MenuContent align="end">
            <MenuItem icon={<Pencil size={14} />} disabled={!on} onClick={onEdit}>
              {sky('Edit')}
            </MenuItem>
            <MenuItem icon={<Trash2 size={14} />} destructive onClick={onRemove}>
              {sky('Delete')}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </li>
  )
}

function Empty({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <div className={`flex items-center justify-between gap-4 px-4 py-3 ${BOX}`}>
      <div>
        <div className="text-[13px] text-main">{title}</div>
        <div className="mt-0.5 text-[12px] text-tertiary">{hint}</div>
      </div>
      {children}
    </div>
  )
}

/** Settings › Skyberga: every saved request of this account on this Mac. */
export function SavedList({
  bridge,
  arrived,
}: {
  bridge: SkybergaSavedBridge
  /** The person came from the bar to edit the request it shows. */
  arrived: boolean
}) {
  const { state, send } = useSaved(bridge)
  const [editing, setEditing] = useState<SavedRequest | 'new' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(arrived)

  if (waiting && state) {
    setWaiting(false)
    setEditing(requestOn(state))
  }
  useEffect(() => {
    if (arrived && state)
      document.getElementById('skyberga-saved')?.scrollIntoView({ block: 'start' })
    // Only the first time the list is there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrived, state === null])

  if (!state || (!state.on && !state.list.length)) return null
  const { list, removed, vault, on } = state
  const remove = async (id: string) => {
    const reply = await send({ type: 'remove', id })

    setProblem(problemText(reply, ''))

    return reply
  }
  const create = (
    <Button size="xs" variant="secondary" disabled={!on} onClick={() => setEditing('new')}>
      <Plus aria-hidden size={12} />
      {sky('New request')}
    </Button>
  )

  return (
    <section id="skyberga-saved" className="mt-8">
      <div className="mb-2 flex min-h-6 items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-main">{sky('Saved requests')}</h2>
        {list.length > 0 && create}
      </div>
      {vault === 'unreadable' ? (
        <Empty
          title={sky('I could not open your saved requests')}
          hint={sky('The file is not as Mexerica left it, so I will not run anything from it.')}
        >
          <Button size="xs" variant="secondary" onClick={() => void send({ type: 'startOver' })}>
            {sky('Delete all and start over')}
          </Button>
        </Empty>
      ) : vault === 'none' ? (
        <Empty
          title={sky('No saved requests')}
          hint={sky('This Mac has no safe place to keep them.')}
        >
          {null}
        </Empty>
      ) : list.length ? (
        <>
          <ul className={`divide-y divide-line-control/60 ${BOX}`}>
            {list.map((request) => (
              <Row
                key={request.id}
                request={request}
                on={on}
                onRun={() =>
                  void send({ type: 'run', id: request.id }).then((reply) =>
                    setProblem(runProblem(reply, request.name)),
                  )
                }
                onEdit={() => setEditing(request)}
                onRemove={() => void remove(request.id)}
              />
            ))}
          </ul>
          {!removed && (
            <p className="mt-2 text-[12px] text-tertiary">
              {sky('To do one again, say or write its name.')}
            </p>
          )}
        </>
      ) : (
        <Empty
          title={sky('No saved requests')}
          hint={sky('Ask Skyberga for something and say “save this as good morning”.')}
        >
          {create}
        </Empty>
      )}
      {removed && (
        <p role="status" className="mt-2 flex items-center gap-1 text-[12px] text-secondary">
          {sky('I deleted “{name}”', { name: removed.name })}
          <Button
            size="xs"
            variant="ghost"
            onClick={() => void send({ type: 'restore', id: removed.id })}
          >
            {sky('Undo')}
          </Button>
        </p>
      )}
      {problem && (
        <p role="alert" className="mt-2 text-[12px] text-status-danger">
          {problem}
        </p>
      )}
      {editing && (
        <SavedEditor
          key={editing === 'new' ? 'new' : editing.id}
          request={editing === 'new' ? null : editing}
          send={send}
          onRemove={remove}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}

/** Here the request itself cannot run: what the card under the bar says is said here too. */
function runProblem(reply: Parameters<typeof problemText>[0], name: string): string | null {
  if (reply && !reply.ok && reply.problem === 'busy') return sky('I am still doing something else')
  if (reply && !reply.ok && reply.problem === 'other')
    return sky('Switch to Act mode to do this step.')

  return reply ? problemText(reply, name) : sky('This step did not work.')
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../../components/ui/menu'
import { useFound } from '../../voice/settings-find.ts'
import { sky } from '../copy.ts'
import { Empty, LIST_BOX } from '../saved/Empty'

import { NoteEditor } from './NoteEditor'
import { problemText } from './problem-text.ts'

import type {
  AppNote,
  NotesState,
  SkybergaNotesBridge,
} from '../../../../shared/mexerica/skyberga-notes.ts'

function Row({
  note: { app, text },
  onEdit,
  onRemove,
}: {
  note: AppNote
  onEdit: () => void
  onRemove: () => void
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div dir="auto" className="break-words text-[13px] text-main">
          {app.name}
        </div>
        <div dir="auto" className="mt-0.5 truncate text-[12px] text-tertiary">
          {text}
        </div>
      </div>
      <Menu modal={false}>
        <MenuTrigger
          render={
            <IconButton label={`${sky('More options')}: ${app.name}`} icon={<MoreHorizontal />} />
          }
        />
        <MenuContent align="end">
          <MenuItem icon={<Pencil size={14} />} onClick={onEdit}>
            {sky('Edit')}
          </MenuItem>
          <MenuItem icon={<Trash2 size={14} />} destructive onClick={onRemove}>
            {sky('Delete')}
          </MenuItem>
        </MenuContent>
      </Menu>
    </li>
  )
}

/** Settings › Skyberga: what the person wrote for each app, on this Mac and in this account. */
export function NotesList({ bridge }: { bridge: SkybergaNotesBridge }) {
  const [state, setState] = useState<NotesState | null>(null)
  const [editing, setEditing] = useState<AppNote | 'new' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const { find, here, mark } = useFound(
    sky('App notes'),
    ...(state?.list ?? []).map((one) => one.app.name),
  )

  const send = useCallback<SkybergaNotesBridge>(
    async (command) => {
      const reply = await bridge(command)

      if (reply?.ok) setState(reply.state)

      return reply
    },
    [bridge],
  )

  useEffect(() => {
    void bridge({ type: 'state' }).then((reply) => {
      if (reply?.ok) setState(reply.state)
    })
  }, [bridge])

  if (!state) return null
  const { list, removed, vault } = state
  const obey = (command: Parameters<typeof send>[0]) =>
    void send(command).then((reply) => setProblem(problemText(reply)))
  const remove = ({ app }: AppNote) => {
    setEditing(null)
    obey({ type: 'remove', bundleId: app.bundleId })
  }
  const create = (
    <Button size="xs" variant="secondary" onClick={() => setEditing('new')}>
      <Plus aria-hidden size={12} />
      {sky('New note')}
    </Button>
  )

  return (
    <section id="skyberga-notes" data-found={mark} hidden={find !== null && !here} className="mt-8">
      <div className="mb-2 flex min-h-6 items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-main">{sky('App notes')}</h2>
        {list.length > 0 && create}
      </div>
      {vault === 'unreadable' ? (
        <Empty
          title={sky('I could not open your notes')}
          hint={sky('The file is not as Mexerica left it, so I will not use anything from it.')}
        >
          <Button size="xs" variant="secondary" onClick={() => obey({ type: 'startOver' })}>
            {sky('Delete all and start over')}
          </Button>
        </Empty>
      ) : vault === 'none' ? (
        <Empty title={sky('No notes')} hint={sky('This Mac has no safe place to keep notes.')} />
      ) : list.length ? (
        <>
          <ul className={`divide-y divide-line-control/60 ${LIST_BOX}`}>
            {list.map((note) => (
              <Row
                key={note.app.bundleId}
                note={note}
                onEdit={() => setEditing(note)}
                onRemove={() => remove(note)}
              />
            ))}
          </ul>
          {!removed && (
            <p className="mt-2 text-[12px] text-tertiary">
              {sky('The AI only gets the note of the app being used.')}
            </p>
          )}
        </>
      ) : (
        <Empty
          title={sky('No notes')}
          hint={sky('Tell Skyberga how to do things in an app, like “sign this way” in Mail.')}
        >
          {create}
        </Empty>
      )}
      {removed && (
        <p role="status" className="mt-2 flex items-center gap-1 text-[12px] text-secondary">
          {sky('I deleted the note for {app}', { app: removed.app.name })}
          <Button size="xs" variant="ghost" onClick={() => obey({ type: 'restore' })}>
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
        <NoteEditor
          note={editing === 'new' ? null : editing}
          list={list}
          send={send}
          onRemove={() => editing !== 'new' && remove(editing)}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}

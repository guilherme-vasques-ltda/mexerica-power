import { t } from '../../i18n'

import { fieldText } from './inputs'
import { Panel } from './Panel'

import type { Command, Item, List, Snapshot } from './contract'
import type { ReactNode } from 'react'

export type ListModal =
  | { kind: 'list'; list?: List }
  | { kind: 'deleteList'; list: List }
  | { kind: 'deleteItem'; item: Item }

export function ListDialog({
  modal,
  snapshot,
  blocked,
  busy,
  notice,
  close,
  send,
}: {
  modal: ListModal
  snapshot: Snapshot
  blocked: boolean
  busy: boolean
  notice: ReactNode
  close: () => void
  send: (command: Command) => void
}) {
  const deleting = modal.kind !== 'list'
  const item = modal.kind === 'deleteItem' ? modal.item : undefined
  const list = modal.kind !== 'deleteItem' ? modal.list : undefined
  const populated =
    modal.kind === 'deleteList' && snapshot.items.some((entry) => entry.listId === list?.id)
  const title = item
    ? t('Delete task')
    : deleting
      ? t('Delete list')
      : list
        ? t('Rename list')
        : t('New list')

  return (
    <Panel
      title={title}
      busy={busy}
      close={close}
      submit={(event) => {
        event.preventDefault()
        if (blocked) return
        if (item) send({ kind: 'item.delete', id: item.id, baseRev: item.rev })
        else if (deleting && list)
          send({ kind: 'list.delete', id: list.id, baseRev: list.rev, moveToInbox: populated })
        else {
          const name = fieldText(new FormData(event.currentTarget), 'name')

          if (!name) return
          send(
            list
              ? { kind: 'list.rename', id: list.id, baseRev: list.rev, name }
              : { kind: 'list.create', id: crypto.randomUUID(), name },
          )
        }
      }}
      actions={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={close}
            data-task-focus={deleting ? '' : undefined}
          >
            {t('Cancel')}
          </button>
          <button
            className={deleting ? 'personal-task-destructive' : 'personal-task-primary'}
            disabled={blocked}
            type="submit"
          >
            {populated ? t('Move tasks and delete list') : deleting ? t('Delete') : t('Save')}
          </button>
        </>
      }
    >
      {item && <p>{t('Delete “{title}”? This cannot be undone.', { title: item.title })}</p>}
      {modal.kind === 'deleteList' && (
        <p>
          {populated
            ? t('All tasks in “{name}” will move to Inbox. No tasks will be deleted.', {
                name: modal.list.name,
              })
            : t('Delete the empty list “{name}”?', { name: modal.list.name })}
        </p>
      )}
      {!deleting && (
        <label>
          {t('List name')}
          <input
            data-task-focus=""
            name="name"
            required
            pattern=".*\S.*"
            maxLength={100}
            disabled={blocked}
            defaultValue={list?.name}
          />
        </label>
      )}
      {notice}
    </Panel>
  )
}

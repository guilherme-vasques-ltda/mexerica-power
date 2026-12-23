import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { DriveFolderPicker } from '../projects/DriveFolderPicker'

import {
  createFolder,
  itemErrorOf,
  itemFolder,
  itemName,
  moveItem,
  removeItem,
  renameItem,
  validName,
} from './items'
import { canListFiles } from './library'

import type { DriveTarget } from './contract'
import type { DriveItem } from './items'

export type ItemDialog =
  | { action: 'create'; target: DriveTarget; folder: string }
  | { action: 'rename' | 'move' | 'remove'; item: DriveItem }

type Props = {
  teamId: string
  userId: string
  dialog: ItemDialog
  /** The folders already listed where the new one goes. */
  siblings: string[]
  onDone: () => void
  onClose: () => void
}

const failure = (error: unknown) => itemErrorOf(error) ?? t('Could not save the change. Try again.')

function NameDialog({ teamId, dialog, siblings, onDone, onClose }: Props) {
  const item = dialog.action === 'create' ? undefined : dialog.item
  const [name, setName] = useState(item ? itemName(item) : '')
  const field = useId()
  const save = useMutation(
    {
      mutationFn: () => {
        if (item) return renameItem(teamId, item, name)
        if (dialog.action !== 'create') throw new Error('Missing item')

        return createFolder(teamId, dialog.target, dialog.folder, name)
      },
      onSuccess: onDone,
    },
    queryClient,
  )
  const value = name.trim().normalize('NFC')
  const changed = !item || value !== itemName(item)
  const taken = changed && (!item || item.type === 'folder') && siblings.includes(value)
  const valid = validName(name, item?.type === 'document')
  const problem = taken
    ? t('A folder with this name already exists here.')
    : value && !valid
      ? t('This name has a character that cannot be used.')
      : save.isError
        ? failure(save.error)
        : undefined

  return (
    <Modal
      open
      title={item ? t('Rename') : t('New folder')}
      appearance="prompt"
      onClose={save.isPending ? undefined : onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid || taken || save.isPending) return
          if (changed) save.mutate()
          else onClose()
        }}
      >
        <ModalBody>
          <label htmlFor={field}>{t('Name')}</label>
          <input
            id={field}
            autoFocus
            className={`${fieldClass} mt-1.5 h-9`}
            maxLength={item?.type === 'document' ? 160 : 255}
            value={name}
            aria-invalid={problem !== undefined}
            aria-describedby={problem ? `${field}-problem` : undefined}
            onChange={(event) => {
              save.reset()
              setName(event.target.value)
            }}
          />
          {problem && (
            <p id={`${field}-problem`} role="alert" className="mt-1.5 text-error">
              {problem}
            </p>
          )}
        </ModalBody>
        <ModalFooter>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={save.isPending}
            onClick={onClose}
          >
            {t('Cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={!valid || taken || save.isPending}>
            {item ? t('Save') : t('Create')}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}

function MoveDialog({
  teamId,
  userId,
  item,
  onDone,
  onClose,
}: Omit<Props, 'dialog' | 'siblings'> & { item: DriveItem }) {
  const move = useMutation(
    { mutationFn: (folder: string) => moveItem(teamId, item, folder), onSuccess: onDone },
    queryClient,
  )
  const { target } = item

  function accepts(folder: string) {
    if (folder === itemFolder(item)) return false
    if (item.type === 'folder' && `${folder}/`.startsWith(`${item.path}/`)) return false
    if (target.scope !== 'bot' || item.type === 'document') return true

    return item.type === 'folder'
      ? /^(?:artifacts|gerados)(?:\/|$)/u.test(folder)
      : canListFiles({ target, folder, search: '', category: 'active' })
  }

  return (
    <DriveFolderPicker
      teamId={teamId}
      userId={userId}
      target={target}
      title={t('Move {name}', { name: itemName(item) })}
      confirmLabel={t('Move here')}
      accepts={accepts}
      pending={move.isPending}
      error={move.isError ? failure(move.error) : undefined}
      onChoose={(folder) => move.mutate(folder)}
      onClose={onClose}
    />
  )
}

function RemoveDialog({
  teamId,
  item,
  onDone,
  onClose,
}: Pick<Props, 'teamId' | 'onDone' | 'onClose'> & { item: DriveItem }) {
  const name = itemName(item)
  const copy = {
    folder: [
      t('Delete the folder “{name}”?', { name }),
      t(
        'Its files go to the trash and its documents are archived. You can restore both. Pages published from it leave the Wiki.',
      ),
      t('Delete'),
    ],
    file: [
      t('Move “{name}” to the trash?', { name }),
      t('You can restore it from the trash until it is deleted for good.'),
      t('Move to the trash'),
    ],
    document: [
      t('Archive document?'),
      t('Editing will be disabled until you restore the document.'),
      t('Archive'),
    ],
  }[item.type]

  return (
    <ConfirmDialog
      open
      destructive
      title={copy[0]!}
      description={copy[1]}
      confirmLabel={copy[2]}
      onClose={onClose}
      onConfirm={async () => {
        // The dialog stays open and shows the message of what it is thrown.
        await removeItem(teamId, item).catch((reason: unknown) => {
          throw new Error(failure(reason))
        })
        onDone()
      }}
    />
  )
}

export function ItemDialogs(props: Props) {
  const { dialog } = props

  if (dialog.action === 'move') return <MoveDialog {...props} item={dialog.item} />
  if (dialog.action === 'remove') return <RemoveDialog {...props} item={dialog.item} />

  return <NameDialog {...props} />
}

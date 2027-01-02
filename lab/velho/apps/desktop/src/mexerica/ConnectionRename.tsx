import { useState } from 'react'

import { Modal } from '../components/Modal'
import { Button } from '../components/ui/button'
import { InputGroup, InputGroupInput } from '../components/ui/input-group'
import { t } from '../i18n'

import { connectionRenameError } from './connection-names'
import { useConnectionRename } from './use-connection-names'

import type { ConnectionNameEntry } from './use-connection-names'

function RenameForm({
  connection,
  teamId,
  onClose,
  onPending,
}: {
  connection: ConnectionNameEntry
  teamId: string
  onClose: () => void
  onPending: (pending: boolean) => void
}) {
  const [opened] = useState(connection)
  const [name, setName] = useState(opened.name ?? '')
  const mutation = useConnectionRename(teamId)
  const fieldId = `connection-name-${connection.id}`

  return (
    <form
      className="space-y-3 px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (mutation.isPending) return
        const trimmed = name.trim()

        onPending(true)
        mutation.mutate(
          {
            target: opened.target,
            change: {
              id: opened.id,
              name: trimmed ? trimmed : null,
              revision: opened.revision,
            },
          },
          {
            onSuccess: onClose,
            onError: (err) => {
              if (connectionRenameError(err) === 'stale') onClose()
            },
            onSettled: () => onPending(false),
          },
        )
      }}
    >
      <label className="text-sm text-main" htmlFor={fieldId}>
        {t('Connection name')}
      </label>
      <InputGroup>
        <InputGroupInput
          id={fieldId}
          maxLength={64}
          value={name}
          placeholder={connection.name === null ? connection.displayName : undefined}
          onChange={(event) => setName(event.target.value)}
        />
      </InputGroup>
      <p className="text-[12px] text-secondary">
        {t('Leave it empty to use the automatic name with a number.')}
      </p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose} disabled={mutation.isPending}>
          {t('Cancel')}
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          {t('Save')}
        </Button>
      </div>
    </form>
  )
}

/** Rename dialog for any connection the names API lists; an empty name restores the numbered label. */
export function ConnectionRenameDialog({
  connection,
  teamId,
  onClose,
}: {
  connection: ConnectionNameEntry | null
  teamId: string
  onClose: () => void
}) {
  const [pending, setPending] = useState(false)

  return (
    <Modal
      open={connection !== null}
      title={t('Rename connection')}
      description={connection?.displayName}
      appearance="prompt"
      onClose={pending ? undefined : onClose}
    >
      {connection && (
        <RenameForm
          key={connection.id}
          connection={connection}
          teamId={teamId}
          onClose={onClose}
          onPending={setPending}
        />
      )}
    </Modal>
  )
}

/** A Rename button with its dialog, shown only when the server lets this member rename. */
export function ConnectionRename({
  connection,
  teamId,
}: {
  connection: ConnectionNameEntry
  teamId: string
}) {
  const [open, setOpen] = useState(false)

  if (!connection.editable) return null

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        aria-label={t('Rename {name}', { name: connection.displayName })}
        onClick={() => setOpen(true)}
      >
        {t('Rename')}
      </Button>
      <ConnectionRenameDialog
        connection={open ? connection : null}
        teamId={teamId}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

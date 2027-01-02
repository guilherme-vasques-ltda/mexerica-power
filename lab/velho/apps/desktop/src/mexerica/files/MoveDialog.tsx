import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { BOT_FOLDERS } from './contract'
import { folderPath } from './labels'

import type { BotFolder, StoredFile } from './contract'

export function MoveDialog({
  file,
  onClose,
  onSave,
}: {
  file: StoredFile | null
  onClose: () => void
  onSave: (change: { name?: string; folder?: string }) => void
}) {
  return (
    <Modal open={file !== null} title={t('Rename or move')} appearance="prompt" onClose={onClose}>
      {file && <MoveForm key={file.id} file={file} onClose={onClose} onSave={onSave} />}
    </Modal>
  )
}

function MoveForm({
  file,
  onClose,
  onSave,
}: {
  file: StoredFile
  onClose: () => void
  onSave: (change: { name?: string; folder?: string }) => void
}) {
  const [name, setName] = useState(file.name)
  const [folder, setFolder] = useState(file.folder)
  const folders = BOT_FOLDERS.includes(file.folder as BotFolder)
    ? [...BOT_FOLDERS]
    : [file.folder, ...BOT_FOLDERS]

  return (
    <form
      className="space-y-3 px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault()
        const trimmed = name.trim()

        if (!trimmed) return
        onSave({
          ...(trimmed !== file.name ? { name: trimmed } : {}),
          ...(folder !== file.folder ? { folder } : {}),
        })
        onClose()
      }}
    >
      <label className="block text-sm text-main" htmlFor={`file-name-${file.id}`}>
        {t('Name')}
      </label>
      <InputGroup>
        <InputGroupInput
          id={`file-name-${file.id}`}
          maxLength={255}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </InputGroup>
      <p className="text-sm text-main">{t('Folder')}</p>
      <AppSelect
        ariaLabel={t('Folder')}
        value={folder}
        onValueChange={setFolder}
        options={folders.map((value) => ({ value, label: folderPath(value) }))}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button type="submit" disabled={!name.trim()}>
          {t('Save')}
        </Button>
      </div>
    </form>
  )
}

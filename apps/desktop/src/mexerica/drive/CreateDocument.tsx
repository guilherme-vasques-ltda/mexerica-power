// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { createDocument, readDocument } from './client'
import { validDraft } from './EditorDraft'
import { scopeOptions, targetKey } from './library'

import type { DriveChoices, DriveDoc, DriveEntry, DriveTarget } from './contract'

export type Source =
  | { kind: 'blank' }
  | { kind: 'import'; title: string; content: string }
  | { kind: 'template'; entry: DriveEntry }

type Props = {
  source: Source
  teamId: string
  choices: DriveChoices
  folder: string
  target: DriveTarget | null
  onCreated: (doc: DriveDoc) => void
  onClose: () => void
}

function initialTitle(source: Source) {
  if (source.kind === 'import') return source.title
  if (source.kind === 'template')
    return t('Copy of {title}', { title: source.entry.title }).slice(0, 160)

  return ''
}

export function CreateDocument({
  teamId,
  source,
  choices,
  folder: initialFolder,
  target,
  onClose,
  onCreated,
}: Props) {
  const [title, setTitle] = useState(() => initialTitle(source))
  const [folder, setFolder] = useState(initialFolder)
  const [destination, setDestination] = useState(targetKey(target ?? { scope: 'personal' }))
  const options = scopeOptions(choices)
  const selected = options.find((option) => option.value === destination)
  const inputId = useId()
  const draft = {
    title: title.trim(),
    folder: folder.trim().normalize('NFC'),
    content: '',
    template: false,
  }
  const create = useMutation(
    {
      mutationFn: async () => {
        if (!selected) throw new Error('Missing target')
        const input = { ...selected.target, ...draft }

        if (source.kind === 'import') input.content = source.content
        if (source.kind === 'template') {
          const original = await readDocument(teamId, source.entry.id)

          if (!original.template || original.archived) throw new Error('Unavailable template')
          input.content = original.content
        }

        return createDocument(teamId, input)
      },
    },
    queryClient,
  )
  const valid = Boolean(selected) && validDraft(draft)

  return (
    <Modal
      open
      onClose={create.isPending ? undefined : onClose}
      title={source.kind === 'import' ? t('Import document') : t('New document')}
    >
      <form
        className="space-y-4 p-5 text-[13px] text-main"
        onSubmit={(event) => {
          event.preventDefault()
          if (valid && !create.isPending) create.mutate(undefined, { onSuccess: onCreated })
        }}
      >
        <label className="block">
          {t('Title')}
          <input
            required
            className={`${fieldClass} mt-1.5 h-9`}
            maxLength={160}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <div>
          <label htmlFor={inputId}>{t('Save to')}</label>
          <AppSelect
            className="mt-1.5"
            id={inputId}
            value={destination}
            options={options}
            onValueChange={setDestination}
          />
        </div>
        <label className="block">
          {t('Project or folder')}
          <input
            className={`${fieldClass} mt-1.5 h-9`}
            maxLength={256}
            placeholder={t('Optional, e.g. Projects/Launch')}
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
          />
        </label>
        {source.kind === 'template' && (
          <p className="truncate text-secondary">
            {t('Template · {name}', { name: source.entry.title })}
          </p>
        )}
        {create.isError && (
          <p role="alert" className="text-error">
            {t('Could not create the document. Check the folder and your access.')}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={create.isPending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" disabled={!valid || create.isPending}>
            {create.isPending ? t('Creating…') : t('Create')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

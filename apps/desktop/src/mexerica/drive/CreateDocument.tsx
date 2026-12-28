// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { createDocument, driveHosts, readDocument } from './client'
import { validDraft } from './EditorDraft'
import { scopeOptions, targetKey } from './library'
import { CHOOSE_HOST, hostOption, placeErrorOf } from './place'
import { useDriveOwnPlace } from './useDriveEnabled'

import type { DriveChoices, DriveDoc, DriveEntry, DriveInput, DriveTarget } from './contract'

export type Source =
  | { kind: 'blank' }
  | {
      kind: 'approved'
      title: string
      read: () => Promise<Pick<DriveInput, 'approvedSource' | 'content'>>
    }
  | { kind: 'import'; title: string; content: string }
  | { kind: 'template'; entry: DriveEntry }

type Props = {
  source: Source
  teamOnly?: boolean
  teamId: string
  choices: DriveChoices
  folder: string
  target: DriveTarget | null
  onCreated: (doc: DriveDoc) => void
  onClose: () => void
}

function initialTitle(source: Source) {
  if (source.kind === 'import' || source.kind === 'approved') return source.title
  if (source.kind === 'template')
    return t('Copy of {title}', { title: source.entry.title }).slice(0, 160)

  return ''
}

export function CreateDocument({
  teamId,
  source,
  teamOnly,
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
  const selected = options.find((option) => option.value === (teamOnly ? 'team' : destination))
  const inputId = useId()
  const hostId = useId()
  const ownPlace = useDriveOwnPlace()
  const [host, setHost] = useState('')
  // The server asks which computer keeps the first document; the form and its draft stay as they are.
  const [chooseHost, setChooseHost] = useState(false)
  const draft = {
    title: title.trim(),
    folder: folder.normalize('NFC'),
    content: '',
    template: false,
  }
  const create = useMutation(
    {
      mutationFn: async () => {
        if (!selected) throw new Error('Missing target')
        const input: DriveInput = { ...selected.target, ...draft }

        if (source.kind === 'approved') {
          if (input.scope !== 'personal' || input.folder) throw new Error('Private copy required')
          Object.assign(input, await source.read())
        }
        if (source.kind === 'import') input.content = source.content
        if (source.kind === 'template') {
          const original = await readDocument(teamId, source.entry.id)

          if (!original.template || original.archived) throw new Error('Unavailable template')
          input.content = original.content
        }

        return createDocument(teamId, chooseHost && host ? { ...input, host } : input)
      },
    },
    queryClient,
  )
  const hosts = useQuery(
    {
      queryKey: ['team', teamId, 'drive', 'hosts'],
      queryFn: () => driveHosts(teamId),
      enabled: chooseHost,
      staleTime: 0,
      gcTime: 0,
    },
    queryClient,
  )
  const hostOptions = (hosts.data ?? []).map(hostOption)
  const valid = Boolean(selected) && validDraft(draft) && (!chooseHost || Boolean(host))
  const failure = create.isError && !(chooseHost && !host) ? create.error : undefined

  function submit() {
    create.mutate(undefined, {
      onSuccess: onCreated,
      onError: (error) => {
        if (ownPlace && parseAtlasError(error).code === CHOOSE_HOST) {
          setChooseHost(true)
          setHost('')
        }
      },
    })
  }

  return (
    <Modal
      open
      onClose={create.isPending ? undefined : onClose}
      title={
        teamOnly
          ? t('New page')
          : source.kind === 'import'
            ? t('Import document')
            : t('New document')
      }
    >
      <form
        className="space-y-4 p-5 text-[13px] text-main"
        onSubmit={(event) => {
          event.preventDefault()
          if (valid && !create.isPending) submit()
        }}
      >
        <label className="block">
          {t('Title')}
          <input
            required
            className={`${fieldClass} mt-1.5 h-9`}
            maxLength={160}
            readOnly={source.kind === 'approved'}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        {source.kind === 'approved' ? (
          <p className="text-secondary">{t('Personal Drive document')}</p>
        ) : teamOnly ? (
          <p className="text-secondary">{t('Shared with the team')}</p>
        ) : (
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
        )}
        {source.kind !== 'approved' && (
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
        )}
        {source.kind === 'template' && (
          <p className="truncate text-secondary">
            {t('Template · {name}', { name: source.entry.title })}
          </p>
        )}
        {chooseHost && (
          <div>
            <label htmlFor={hostId}>{t('Computer that keeps your documents')}</label>
            <AppSelect
              className="mt-1.5"
              id={hostId}
              value={host}
              options={hostOptions}
              placeholder={hosts.isPending ? t('Loading…') : t('Choose a computer')}
              onValueChange={setHost}
            />
          </div>
        )}
        {failure !== undefined && (
          <p role="alert" className="text-error">
            {placeErrorOf(failure) ??
              t('Could not create the document. Check the folder and your access.')}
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

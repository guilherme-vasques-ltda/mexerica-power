import { useMutation } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { DriveFolderPicker } from '../projects/DriveFolderPicker'

import { driveLinkFilterForFile, openDriveFile } from './capy-drive'
import { call } from './personal-capy-queries'
import { CapyFileSummary } from './PersonalCapyFiles'

import type { CapyFile, Scope } from './personal-capy-queries'
import type { Delivery } from './personal-capy-saving'
import type { CapyTarget } from '../../../shared/mexerica/personal-capy-contract'

type Saved = { file: { id: string }; existing: boolean }

type Props = {
  scope: Scope
  target: CapyTarget
  captain: string
  delivery: Delivery
  reread: () => Promise<CapyFile | undefined>
  onSaved: (file: CapyFile, id: string) => void
  onClose: () => void
}

/** Refusals this screen words itself; anything else is shown as the server put it. */
function refusal(code: string | undefined) {
  switch (code) {
    case 'capy_file_unavailable':
      return t('This file is no longer available in Capy.')
    case 'storage_file_too_large':
      return t('This file is too large.')
    case 'storage_quota_exceeded':
      return t('There is no room left for this file.')
    case 'capy_file_incomplete':
      return t('The download did not finish. Try again.')
    case 'storage_provider_unavailable':
      return t('Where your files go is offline. Try again later.')
    case 'capy_folder_unavailable':
      return t('This folder is no longer there. Choose another.')
    default:
      return undefined
  }
}

/** What will be saved, from whom and where to. Saving from here is the person's yes. */
export function CapySaveDialog(props: Props) {
  const { scope, target, captain, delivery, onClose } = props
  const [file, setFile] = useState(delivery.file)
  const [changed, setChanged] = useState(false)
  const [folder, setFolder] = useState('')
  const [picking, setPicking] = useState(false)
  const sending = useRef(false)
  const title = t('Save to Drive')

  const save = useMutation(
    {
      networkMode: 'always',
      mutationFn: () =>
        call<Saved>(scope, {
          kind: 'capy-save-file',
          ...target,
          ...delivery.page,
          message: delivery.message.id,
          file: file.id,
          folder,
          expected: {
            name: file.name,
            size: file.size,
            ...(file.version ? { version: file.version } : {}),
          },
        }),
      onSuccess: (result) => props.onSaved(file, result.file.id),
      onError: async (error) => {
        const { code } = parseAtlasError(error)

        if (code === 'capy_file_changed') {
          const fresh = await props.reread()

          if (fresh) {
            setFile(fresh)
            setChanged(true)
          } else toast.error(title, t('This file is no longer available in Capy.'))

          return
        }
        const words = refusal(code)

        if (words) toast.error(t('Could not save to Drive'), words)
        else
          toast.apiError(t('Could not save to Drive'), error, {
            fallback: t('Check your connection and try again.'),
          })
      },
      onSettled: () => {
        sending.current = false
      },
    },
    queryClient,
  )
  const submit = () => {
    if (sending.current) return
    sending.current = true
    setChanged(false)
    save.mutate()
  }
  const done = save.data
  const sent = delivery.message.at && new Date(delivery.message.at)
  const where = folder ? `${t('Drive')} / ${folder.split('/').join(' / ')}` : t('Drive')

  return (
    <>
      <Modal open title={title} onClose={save.isPending ? undefined : onClose}>
        <ModalBody>
          <div data-ph-mask="" className="space-y-3">
            <div className="flex items-center gap-2">
              <CapyFileSummary name={file.name} bytes={file.size} />
            </div>
            <dl className="space-y-2">
              <div className="flex justify-between gap-3">
                <dt className="text-tertiary">{t('From')}</dt>
                <dd className="min-w-0 text-end [overflow-wrap:anywhere]">
                  <bdi>{captain}</bdi>
                  {sent && ` · ${sent.toLocaleDateString(locale, { dateStyle: 'medium' })}`}
                </dd>
              </div>
              {file.version && (
                <div className="flex justify-between gap-3">
                  <dt className="text-tertiary">{t('Version')}</dt>
                  <dd dir="auto" className="min-w-0 text-end [overflow-wrap:anywhere]">
                    {file.version}
                  </dd>
                </div>
              )}
              {!done && (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-tertiary">{t('Folder')}</dt>
                  <dd className="flex min-w-0 items-center gap-2">
                    <bdi className="min-w-0 truncate" title={where}>
                      {where}
                    </bdi>
                    <Button
                      size="xs"
                      variant="secondary"
                      aria-label={t('Choose folder')}
                      disabled={save.isPending}
                      onClick={() => setPicking(true)}
                    >
                      {t('Change')}
                    </Button>
                  </dd>
                </div>
              )}
            </dl>
            <p role="status" className="text-secondary empty:hidden">
              {done
                ? done.existing
                  ? t('Already in your Drive')
                  : t('Saved to your Drive')
                : save.isPending
                  ? t('Saving…')
                  : changed
                    ? t('This file changed in Capy. Check the new details and save again.')
                    : ''}
            </p>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button size="sm" variant="ghost" disabled={save.isPending} onClick={onClose}>
            {done ? t('Done') : t('Cancel')}
          </Button>
          {/* One button that changes its words, so the keyboard stays on it. */}
          <Button
            size="sm"
            aria-disabled={save.isPending}
            onClick={() => {
              if (!done) return submit()
              onClose()
              openDriveFile(scope.teamId, driveLinkFilterForFile(scope.userId, done.file.id))
            }}
          >
            {done ? t('Open in Drive') : save.isPending ? t('Saving…') : t('Save')}
          </Button>
        </ModalFooter>
      </Modal>
      {picking && (
        <DriveFolderPicker
          teamId={scope.teamId}
          userId={scope.userId}
          target={{ scope: 'personal' }}
          accepts={() => true}
          onChoose={(chosen) => {
            setFolder(chosen)
            setPicking(false)
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  )
}

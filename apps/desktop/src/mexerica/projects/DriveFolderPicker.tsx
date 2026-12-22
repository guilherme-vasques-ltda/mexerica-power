import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { FolderPath } from '../drive/FolderPath'
import { start } from '../drive/library'
import { LibraryRows } from '../drive/LibraryRows'
import { useDriveLibrary } from '../drive/useDriveLibrary'

import type { DriveTarget } from '../drive/contract'

type Props = {
  teamId: string
  userId: string
  /** Another place than the team's Drive, walked with the person's own access to it. */
  target?: DriveTarget
  title?: string
  confirmLabel?: string
  /** Which open folder can be picked; without it, any but the top. */
  accepts?: (folder: string) => boolean
  pending?: boolean
  error?: string
  onChoose: (folder: string) => void
  onClose: () => void
}

/** Walks the folders of a Drive, the team's through its read-only listings, and picks the open one. */
export function DriveFolderPicker({
  teamId,
  userId,
  target,
  title = t('Choose folder'),
  confirmLabel = t('Use this folder'),
  accepts = Boolean,
  pending = false,
  error,
  onChoose,
  onClose,
}: Props) {
  const [folder, setFolder] = useState('')
  const location = { ...start('team.drive'), target: target ?? { scope: 'team' as const }, folder }
  const { rows, loading, failed, refresh } = useDriveLibrary({
    teamId,
    userId,
    page: 'team.drive',
    location,
    browseOnly: !target,
  })

  return (
    <Modal open onClose={pending ? undefined : onClose} title={title}>
      <ModalBody>
        <div className="min-h-48 text-[13px] text-main">
          <FolderPath
            browseOnly
            bot={target?.scope === 'bot'}
            folder={folder}
            onFolder={setFolder}
          />
          {loading && (
            <p role="status" className="p-3 text-secondary">
              {t('Loading…')}
            </p>
          )}
          {failed && (
            <p role="alert" className="p-3 text-secondary">
              {t('Some items could not be loaded.')}{' '}
              <Button size="xs" variant="ghost" onClick={refresh}>
                {t('Retry')}
              </Button>
            </p>
          )}
          {!loading && !failed && !rows.folders.length && (
            <p className="p-3 text-secondary">{t('No folders here')}</p>
          )}
          {!loading && !failed && (
            <LibraryRows
              rows={{ folders: rows.folders, docs: [], files: [] }}
              location={location}
              options={[]}
              userId={userId}
              wiki={false}
              onFolder={(name) => setFolder(folder ? `${folder}/${name}` : name)}
              onOpen={() => {}}
            />
          )}
          {error && (
            <p role="alert" className="p-3 text-error">
              {error}
            </p>
          )}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button size="sm" variant="ghost" disabled={pending} onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          disabled={!accepts(folder) || loading || failed || pending}
          onClick={() => onChoose(folder)}
        >
          {confirmLabel}
        </Button>
      </ModalFooter>
    </Modal>
  )
}

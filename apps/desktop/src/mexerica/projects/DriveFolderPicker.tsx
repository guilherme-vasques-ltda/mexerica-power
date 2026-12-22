import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { FolderPath } from '../drive/FolderPath'
import { start } from '../drive/library'
import { LibraryRows } from '../drive/LibraryRows'
import { useDriveLibrary } from '../drive/useDriveLibrary'

type Props = {
  teamId: string
  userId: string
  onChoose: (folder: string) => void
  onClose: () => void
}

/** Walks the folders of the team's Drive through its read-only listings and picks the open one. */
export function DriveFolderPicker({ teamId, userId, onChoose, onClose }: Props) {
  const [folder, setFolder] = useState('')
  const location = { ...start('team.drive'), target: { scope: 'team' as const }, folder }
  const { rows, loading, failed, refresh } = useDriveLibrary({
    teamId,
    userId,
    page: 'team.drive',
    location,
    browseOnly: true,
  })

  return (
    <Modal open onClose={onClose} title={t('Choose folder')}>
      <ModalBody>
        <div className="min-h-48 text-[13px] text-main">
          <FolderPath browseOnly folder={folder} onFolder={setFolder} />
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
        </div>
      </ModalBody>
      <ModalFooter>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button size="sm" disabled={!folder || loading || failed} onClick={() => onChoose(folder)}>
          {t('Use this folder')}
        </Button>
      </ModalFooter>
    </Modal>
  )
}

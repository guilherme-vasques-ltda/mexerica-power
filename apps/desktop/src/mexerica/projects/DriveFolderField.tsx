// A project's shortcut to a folder of the team's Drive (MEP-1608). It only opens the read-only
// browser, which checks the person's own access: nothing is created, moved or shared here.
import { Folder } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { useDriveBrowser } from '../drive/browser'
import { start } from '../drive/library'
import { useDriveLibrary } from '../drive/useDriveLibrary'

import { DriveFolderPicker } from './DriveFolderPicker'
import { openProjectDriveFolder } from './project-page'

type Props = {
  teamId: string
  userId: string
  folder: string
  editable: boolean
  disabled: boolean
  onChange: (folder: string | null) => void
}

export function DriveFolderField({ teamId, userId, folder, editable, disabled, onChange }: Props) {
  const { available } = useDriveBrowser(teamId, userId)
  const [choosing, setChoosing] = useState(false)

  if (!available || (!folder && !editable)) return null

  return (
    <div role="group" aria-label={t('Drive folder')} className="mt-4 text-[13px] text-main">
      <p>{t('Drive folder')}</p>
      <p className="mt-0.5 text-[12px] text-secondary">
        {t(
          "A shortcut to a folder path in the team's Drive. If the folder is renamed, choose it again. It does not change who can open it.",
        )}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {folder && (
          <>
            <span className="flex min-w-0 items-center gap-1.5 font-medium break-all">
              <Folder className="size-4 shrink-0 text-secondary" aria-hidden />
              {folder}
            </span>
            <Button
              size="xs"
              variant="secondary"
              onClick={() => openProjectDriveFolder(teamId, folder)}
            >
              {t('Open folder')}
            </Button>
          </>
        )}
        {editable && (
          <Button
            size="xs"
            variant={folder ? 'ghost' : 'secondary'}
            disabled={disabled}
            onClick={() => setChoosing(true)}
          >
            {folder ? t('Change') : t('Choose folder')}
          </Button>
        )}
        {editable && folder && (
          <Button size="xs" variant="ghost" disabled={disabled} onClick={() => onChange(null)}>
            {t('Remove')}
          </Button>
        )}
      </div>
      {folder && <MissingFolder teamId={teamId} userId={userId} folder={folder} />}
      {choosing && (
        <DriveFolderPicker
          teamId={teamId}
          userId={userId}
          onChoose={(next) => {
            onChange(next)
            setChoosing(false)
          }}
          onClose={() => setChoosing(false)}
        />
      )}
    </div>
  )
}

/** Drive folders are paths, so one that was renamed or emptied lists nothing. */
function MissingFolder({ teamId, userId, folder }: Pick<Props, 'teamId' | 'userId' | 'folder'>) {
  const { rows, loading, failed } = useDriveLibrary({
    teamId,
    userId,
    page: 'team.drive',
    location: start('team.drive', folder),
    browseOnly: true,
  })

  if (loading || failed || rows.folders.length || rows.docs.length || rows.files.length) return null

  return (
    <p role="status" className="mt-1.5 text-[12px] text-warning">
      {t('This folder is empty or was renamed in Drive.')}
    </p>
  )
}

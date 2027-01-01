import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { makesFolder, newFolderNote } from '../drive-folder-words'
import { DriveFolderPicker } from '../DriveFolderPicker'
import { DriveFolderPath, OpenDriveFolder } from '../DriveFolderRow'

import type { ProjectDraft } from '../contract'

/** Where a new project's folder will be in Drive, another one in its place, or none. */
export function NewDriveFolder({
  teamId,
  userId,
  draft,
  offered,
  disabled,
  onChange,
}: {
  teamId: string
  userId: string
  draft: ProjectDraft
  /** The server makes the folder; an older one only points to one that exists. */
  offered: boolean
  disabled: boolean
  onChange: (folder: string | null | undefined) => void
}) {
  const [choosing, setChoosing] = useState(false)
  const chosen = draft.driveFolder
  const made = offered && makesFolder(draft)
  const name = draft.name.trim() || t('project name')

  return (
    <div role="group" aria-label={t('Drive folder')} className="mt-4 text-[13px] text-main">
      <p>{t('Drive folder')}</p>
      <p className="mt-0.5 text-[12px] text-secondary">{newFolderNote(draft, offered)}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {made && (
          <DriveFolderPath
            path={`${t('Projects')}/${name.replaceAll('/', '-')}`}
            own={draft.visibility === 'private'}
          />
        )}
        {chosen && (
          <>
            <DriveFolderPath path={chosen} own={false} />
            <OpenDriveFolder teamId={teamId} userId={userId} path={chosen} own={false} />
          </>
        )}
        {offered && !made && draft.visibility !== 'members' && (
          <Button
            size="xs"
            variant="secondary"
            disabled={disabled}
            onClick={() => onChange(undefined)}
          >
            {t('Create folder')}
          </Button>
        )}
        <Button
          size="xs"
          variant={made || chosen ? 'ghost' : 'secondary'}
          disabled={disabled}
          onClick={() => setChoosing(true)}
        >
          {made || chosen ? t('Choose another folder') : t('Choose folder')}
        </Button>
        {(made || chosen) && (
          <Button size="xs" variant="ghost" disabled={disabled} onClick={() => onChange(null)}>
            {t('No folder')}
          </Button>
        )}
      </div>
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

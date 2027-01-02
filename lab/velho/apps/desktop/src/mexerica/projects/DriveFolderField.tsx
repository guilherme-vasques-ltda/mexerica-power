// A saved project's folder in Drive (MEP-1608, MEP-2830): the one made for it, in its maker's own Drive
// or the team's, or one of the team's picked by hand. It shows who opens the folder, which who sees
// the project never changes.
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { useDriveBrowser } from '../drive/browser'

import { DriveFolderPicker } from './DriveFolderPicker'
import { noFolderForMembers, whoOpens } from './drive-folder-words'
import { DriveFolderPath, OpenDriveFolder } from './DriveFolderRow'
import { useDriveFolderMaker } from './useDriveFolderMaker'
import { useFolderMissing } from './useFolderMissing'

import type { ProjectDraft, ServerProject } from './contract'
import type { ReactNode } from 'react'

type Props = {
  teamId: string
  userId: string
  project: ServerProject
  draft: Pick<ProjectDraft, 'driveFolder' | 'visibility'>
  disabled: boolean
  onChange: (folder: string | null) => void
  /** The server already saved the folder it made. */
  onMade?: (saved: ServerProject) => void
}

export function DriveFolderField(props: Props) {
  const { teamId, userId, project, draft, disabled, onChange, onMade } = props
  const { available } = useDriveBrowser(teamId, userId)
  const maker = useDriveFolderMaker(teamId, onMade)
  const [choosing, setChoosing] = useState(false)
  const team = draft.driveFolder === undefined ? project.driveFolder : draft.driveFolder
  const path = team ?? (draft.driveFolder ? undefined : project.personalDriveFolder)
  const own = !team && Boolean(path)
  const editable = project.canEdit
  // Made where who sees the project now can open it, so not over a choice still to be saved.
  const settled = draft.driveFolder === undefined && draft.visibility === project.visibility
  const makes = maker.offered && editable && settled && project.visibility !== 'members'
  const fits = own === (project.visibility === 'private')
  const busy = disabled || maker.pending
  const create = (label: string) => (
    <Button size="xs" variant="secondary" disabled={busy} onClick={() => maker.make(project.id)}>
      {label}
    </Button>
  )

  if (!available || (!path && !editable)) return null

  return (
    <div role="group" aria-label={t('Drive folder')} className="mt-4 text-[13px] text-main">
      <p>{t('Drive folder')}</p>
      {(path || draft.visibility === 'members') && (
        <p className="mt-0.5 text-[12px] text-secondary">
          {path ? whoOpens(draft, own) : noFolderForMembers()}
        </p>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {path && (
          <>
            <DriveFolderPath path={path} own={own} />
            <OpenDriveFolder teamId={teamId} userId={userId} path={path} own={own} />
          </>
        )}
        {makes && !path && create(t('Create folder'))}
        {makes &&
          path &&
          !fits &&
          create(own ? t('Create one for the team') : t('Create one only I open'))}
        {editable && (
          <Button
            size="xs"
            variant={path ? 'ghost' : 'secondary'}
            disabled={busy}
            onClick={() => setChoosing(true)}
          >
            {path ? t('Change') : t('Choose folder')}
          </Button>
        )}
        {editable && team && (
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => onChange(null)}>
            {t('Remove')}
          </Button>
        )}
      </div>
      {path && (
        <MissingFolder teamId={teamId} userId={userId} path={path} own={own}>
          {makes && fits && create(t('Create folder'))}
        </MissingFolder>
      )}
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

function MissingFolder({
  children,
  ...folder
}: Parameters<typeof useFolderMissing>[0] & { children: ReactNode }) {
  if (!useFolderMissing(folder)) return null

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      <p role="status" className="text-[12px] text-warning">
        {t('This folder is empty or was renamed in Drive.')}
      </p>
      {children}
    </div>
  )
}

/** Said before who sees the project is saved: the folder stays where it is, open to who it was. */
export function DriveFolderStays({ project, draft }: Pick<Props, 'project' | 'draft'>) {
  const { visibility, driveFolder, personalDriveFolder } = project

  if (draft.visibility === visibility) return null
  const stays =
    driveFolder && visibility === 'team'
      ? t('The folder {folder} in Drive stays open to everyone in the team.', {
          folder: driveFolder,
        })
      : personalDriveFolder && visibility === 'private'
        ? t('The project’s folder in Drive stays yours alone. Nobody else opens it.')
        : ''

  return stays ? (
    <p role="status" className="text-[12px] text-secondary">
      {stays}
    </p>
  ) : null
}

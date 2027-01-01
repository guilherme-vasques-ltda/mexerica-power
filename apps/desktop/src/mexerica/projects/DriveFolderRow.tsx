import { Folder } from 'lucide-react'
import { Fragment } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { openProjectDriveFolder } from './project-page'

export type DriveFolderPlace = { teamId: string; userId: string; path: string; own: boolean }

/** Which Drive it is in, and the path there. */
export function DriveFolderPath({ path, own }: Pick<DriveFolderPlace, 'path' | 'own'>) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 font-medium break-all">
      <Folder className="size-4 shrink-0 text-secondary" aria-hidden />
      <span>
        <span className="font-normal text-secondary">{own ? t('My Drive') : t('Team Drive')}</span>
        {path.split('/').map((name, level) => (
          <Fragment key={path.split('/', level + 1).join('/')}>
            <span className="mx-1 font-normal text-secondary">/</span>
            <bdi>{name}</bdi>
          </Fragment>
        ))}
      </span>
    </span>
  )
}

export function OpenDriveFolder({ teamId, userId, path, own }: DriveFolderPlace) {
  return (
    <Button
      size="xs"
      variant="secondary"
      onClick={() => openProjectDriveFolder(teamId, path, own ? userId : undefined)}
    >
      {t('Open folder')}
    </Button>
  )
}

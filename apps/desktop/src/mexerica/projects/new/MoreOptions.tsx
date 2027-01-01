import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronRight } from 'lucide-react'

import { t } from '../../../i18n'
import { useDriveBrowser } from '../../drive/browser'
import { CategoryField } from '../CategoryField'
import { useProjectCategoriesEnabled, useProjectDriveFolderEnabled } from '../queries'

import { NewDriveFolder } from './NewDriveFolder'

import type { ProjectDraft } from '../contract'

/** A new project's category and Drive folder, closed until asked for. */
export function MoreOptions({
  teamId,
  userId,
  draft,
  makesFolders,
  disabled,
  onChange,
}: {
  teamId: string
  userId: string
  draft: ProjectDraft
  makesFolders: boolean
  disabled: boolean
  onChange: (patch: Partial<ProjectDraft>) => void
}) {
  const categories = useProjectCategoriesEnabled(teamId)
  const driveFolders = useProjectDriveFolderEnabled(teamId)
  const drive = useDriveBrowser(teamId, userId).available && driveFolders

  if (!categories && !drive) return null

  return (
    <Collapsible.Root>
      <Collapsible.Trigger className="group flex items-center gap-1.5 rounded-md text-secondary outline-none hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus">
        <ChevronRight
          aria-hidden
          className="size-3.5 group-data-[panel-open]:rotate-90 rtl:rotate-180 rtl:group-data-[panel-open]:rotate-90"
        />
        {t('More options')}
      </Collapsible.Trigger>
      <Collapsible.Panel className="pt-3">
        {categories && (
          <CategoryField
            category={draft.category}
            disabled={disabled}
            onChange={(category) => onChange({ category })}
          />
        )}
        {drive && (
          <NewDriveFolder
            teamId={teamId}
            userId={userId}
            draft={draft}
            offered={makesFolders}
            disabled={disabled}
            onChange={(driveFolder) => onChange({ driveFolder })}
          />
        )}
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}

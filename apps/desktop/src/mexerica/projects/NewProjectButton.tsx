import { FolderGit2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { openProjectDialog } from './dialog-store'
import { useProjectsEnabled } from './queries'

/** In Add project: a team project with GitHub repositories, when the server keeps them. */
export function NewProjectButton({ teamId, onOpen }: { teamId: string; onOpen: () => void }) {
  const enabled = useProjectsEnabled(teamId)

  if (!enabled) return null

  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={() => {
        onOpen()
        openProjectDialog({ teamId })
      }}
    >
      <FolderGit2 className="size-3.5" />
      {t('GitHub project')}
    </Button>
  )
}

import { Plus, Settings2 } from 'lucide-react'
import { useCallback } from 'react'

import { RowButton } from '../../components/sidebar/project-actions'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { startNextTaskIn } from '../../lib/taskProjects'

import { localProjectFolder } from './client'
import { openProjectDialog, useOpenProjectDialog } from './dialog-store'
import { ProjectDialog } from './ProjectDialog'
import { useServerProjects } from './queries'
import { withServerProjects } from './sidebar'

import type { ServerProject } from './contract'
import type { Item } from '../../components/sidebar/types'

/**
 * The team's projects in Tasks: a row each, with its settings and "+", which starts a task in it.
 * On this computer the task works in the project's folder under the home folder; on another, the
 * agent is told where to clone.
 */
export function useServerProjectRows(
  teamId: string,
  onSelect: (key: string) => void,
  toggleGroup: (section: { title: string }) => void,
) {
  const projects = useServerProjects(teamId)
  const open = useOpenProjectDialog()

  const start = useCallback(
    (project: ServerProject) => {
      localProjectFolder(teamId, project.folder).then(
        (path) => {
          startNextTaskIn(teamId, path, project.name, project.id)
          onSelect('team.agent')
        },
        (error: unknown) => toast.apiError(t('Could not open the project'), error),
      )
    },
    [teamId, onSelect],
  )

  const wrap = useCallback(
    (items: Item[]) =>
      withServerProjects(items, projects, (key, project) => ({
        onActivate: () => toggleGroup({ title: key }),
        ...(project && {
          actions: (
            <>
              <RowButton
                label={t('Project settings')}
                onPress={() => openProjectDialog({ teamId, project })}
              >
                <Settings2 className="size-3.5" />
              </RowButton>
              <RowButton
                label={t('New task in {name}', { name: project.name })}
                onPress={() => start(project)}
              >
                <Plus className="size-3.5" />
              </RowButton>
            </>
          ),
        }),
      })),
    [projects, teamId, toggleGroup, start],
  )

  const modal = open?.teamId === teamId && (
    <ProjectDialog
      key={open.project?.id ?? 'new'}
      teamId={teamId}
      project={open.project}
      onClose={() => openProjectDialog(null)}
    />
  )

  return { wrap, modal }
}

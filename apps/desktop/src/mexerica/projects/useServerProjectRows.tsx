import { FolderKanban, LayoutList, Plus, Settings2 } from 'lucide-react'
import { useCallback } from 'react'

import { RowButton } from '../../components/sidebar/project-actions'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { openInApp } from '../../app/workspace/openInApp'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { startNextTaskIn } from '../../lib/taskProjects'

import { localProjectFolder } from './client'
import { openProjectDialog, useOpenProjectDialog } from './dialog-store'
import { ProjectDialog } from './ProjectDialog'
import { useProjectsAreaEnabled, useServerProjects } from './queries'
import { PROJECTS_AREA_ROW, withServerProjects } from './sidebar'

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
  const area = useProjectsAreaEnabled(teamId)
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

  const showWork = useCallback(
    (project: ServerProject) =>
      openInApp(
        pageLocationForNavigation(
          emptyNavigation({ kind: 'team', teamId }, 'team.projects', { filter: project.id }),
        ).href,
      ),
    [teamId],
  )

  const wrap = useCallback(
    (items: Item[]) => {
      const rows = withServerProjects(items, projects, (key, project) => ({
        onActivate: () => toggleGroup({ title: key }),
        ...(project && {
          actions: (
            <>
              {area && (
                <RowButton
                  label={t('See the work in {name}', { name: project.name })}
                  onPress={() => showWork(project)}
                >
                  <LayoutList className="size-3.5" />
                </RowButton>
              )}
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
      }))

      // Mexerica: every project's work in one place (Projects area, MEP-620).
      return area && projects.length
        ? [
            {
              key: PROJECTS_AREA_ROW,
              label: t('Projects'),
              icon: FolderKanban,
              enabled: true,
              onActivate: () => onSelect('team.projects'),
            },
            ...rows,
          ]
        : rows
    },
    [projects, teamId, toggleGroup, start, area, showWork, onSelect],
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

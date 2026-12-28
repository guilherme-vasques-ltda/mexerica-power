// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Brain, Plus, Terminal, X } from 'lucide-react'
import { useCallback, useState } from 'react'

import { t } from '../../i18n'
import {
  projectName,
  removeProject,
  startNextTaskIn,
  useAddedProjects,
} from '../../lib/taskProjects'
import { useCapyProjectRows } from '../../mexerica/bot-bridge/useCapyProjectRows'
import { ProjectEditor } from '../../mexerica/project-memory/ProjectEditor'
import { useMemoryProjects } from '../../mexerica/project-memory/projects'
import { WorkingFolder } from '../../mexerica/project-memory/WorkingFolder'
import { workspaceRequest } from '../../mexerica/project-workspaces/projectWorkspaceClient.ts'
import { useProjectWorkspaces } from '../../mexerica/project-workspaces/useProjectWorkspaces.ts'
import { useServerProjectRows } from '../../mexerica/projects/useServerProjectRows'
import { toast } from '../ui/toast.ts'

import { NewChatButton } from './NewChatButton'
import { AddProjectButton, RowButton } from './project-actions'
import { withProjects } from './task-projects'

import type { MemoryProject } from '../../mexerica/project-memory/contract'
import type { CommandContext } from '../../mexerica/project-workspaces/contract.ts'
import type { Item, Section } from './types'
import type { ReactNode } from 'react'

/** The "+" beside Chats, which opens what it created, and Add project beside Tasks. */
export function chatSectionActions(
  teamId: string,
  onSelect: (key: string) => void,
): Record<string, ReactNode> {
  return {
    Channels: (
      <NewChatButton
        teamId={teamId}
        onCreated={(sessionId) => onSelect(`agent-session:${sessionId}`)}
      />
    ),
    Tasks: <AddProjectButton teamId={teamId} />,
  }
}

/**
 * Groups Tasks under their projects; a project's "+" starts a new task in it,
 * and a plain New task starts in none.
 */
export function useProjectRows(
  teamId: string,
  onSelect: (key: string) => void,
  toggleGroup: (section: Pick<Section, 'title'>) => void,
  launch?: (context: CommandContext) => void,
) {
  const added = useAddedProjects(teamId)
  const worktrees = useProjectWorkspaces(teamId)
  const { projects } = useMemoryProjects(teamId)
  const server = useServerProjectRows(teamId, onSelect, toggleGroup)
  const [dialog, setDialog] = useState<{
    teamId: string
    project: MemoryProject
    kind: 'edit' | 'select' | 'commands'
  }>()
  const start = useCallback(
    (project: MemoryProject, folder: string) => {
      setDialog(undefined)
      startNextTaskIn(teamId, folder, `${project.name} · ${projectName(folder)}`)
      onSelect('team.agent')
    },
    [teamId, onSelect],
  )

  const openCommands = useCallback(
    async (folder: string) => {
      try {
        const project =
          (await workspaceRequest('project-workspaces:project', teamId, { path: folder })) ??
          (await workspaceRequest('project-workspaces:authorize', teamId, { path: folder }))

        if (project) launch?.({ projectId: project.id })
      } catch {
        toast.error(t('Could not access project workspace.'))
      }
    },
    [launch, teamId],
  )

  const folderRows = useCallback(
    (tasks: Item[]) =>
      withProjects(
        tasks,
        added,
        (key, path, empty, project) => ({
          onActivate: () => toggleGroup({ title: key }),
          ...(project && {
            actions: (
              <>
                <RowButton
                  label={t('Project memory')}
                  onPress={() => setDialog({ teamId, project, kind: 'edit' })}
                >
                  <Brain className="size-3.5" />
                </RowButton>
                {launch && (
                  <RowButton
                    label={t('Project commands')}
                    onPress={() => {
                      if (project.folders.length === 1) void openCommands(project.folders[0])
                      else setDialog({ teamId, project, kind: 'commands' })
                    }}
                  >
                    <Terminal className="size-3.5" />
                  </RowButton>
                )}
                <RowButton
                  label={t('New task in {name}', { name: project.name })}
                  onPress={() =>
                    project.folders.length === 1
                      ? start(project, project.folders[0])
                      : setDialog({ teamId, project, kind: 'select' })
                  }
                >
                  <Plus className="size-3.5" />
                </RowButton>
              </>
            ),
          }),
          // Only a folder added on this computer can start a task here.
          ...(!project &&
            path &&
            added.includes(path) && {
              actions: (
                <>
                  <RowButton
                    label={t('New task in {name}', { name: projectName(path) })}
                    onPress={() => {
                      startNextTaskIn(teamId, path)
                      onSelect('team.agent')
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  </RowButton>
                  {launch && (
                    <RowButton
                      label={t('Project commands')}
                      onPress={() => void openCommands(path)}
                    >
                      <Terminal className="size-3.5" />
                    </RowButton>
                  )}
                  {empty && (
                    <RowButton
                      label={t('Remove project')}
                      onPress={() => removeProject(teamId, path)}
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={2} />
                    </RowButton>
                  )}
                </>
              ),
            }),
        }),
        projects,
        worktrees,
      ),
    [added, teamId, onSelect, toggleGroup, projects, start, worktrees, launch, openCommands],
  )
  const { wrap } = server
  const capy = useCapyProjectRows(teamId, toggleGroup)
  const rows = useCallback(
    (tasks: Item[]) => capy(wrap(folderRows(tasks))),
    [capy, wrap, folderRows],
  )
  const select = useCallback(
    (key: string) => {
      if (key === 'team.agent') startNextTaskIn(teamId, null)
      onSelect(key)
    },
    [teamId, onSelect],
  )

  const close = () => setDialog(undefined)
  const modal =
    dialog?.teamId === teamId &&
    (dialog.kind === 'edit' ? (
      <ProjectEditor teamId={teamId} project={dialog.project} onClose={close} />
    ) : (
      <WorkingFolder
        project={dialog.project}
        onChoose={(folder) => {
          if (dialog.kind === 'commands') {
            close()
            void openCommands(folder)
          } else start(dialog.project, folder)
        }}
        onClose={close}
      />
    ))

  return { rows, select, modal }
}

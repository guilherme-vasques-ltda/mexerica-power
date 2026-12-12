// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Brain, Plus, X } from 'lucide-react'
import { useCallback, useState } from 'react'

import { t } from '../../i18n'
import {
  projectName,
  removeProject,
  startNextTaskIn,
  useAddedProjects,
} from '../../lib/taskProjects'
import { ProjectEditor } from '../../mexerica/project-memory/ProjectEditor'
import { useMemoryProjects } from '../../mexerica/project-memory/projects'
import { WorkingFolder } from '../../mexerica/project-memory/WorkingFolder'
import { useServerProjectRows } from '../../mexerica/projects/useServerProjectRows'

import { NewChatButton } from './NewChatButton'
import { AddProjectButton, RowButton } from './project-actions'
import { withProjects } from './task-projects'

import type { Item, Section } from './types'
import type { MemoryProject } from '../../mexerica/project-memory/contract'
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
) {
  const added = useAddedProjects(teamId)
  const { projects } = useMemoryProjects(teamId)
  const { wrap: serverRows, modal: serverModal } = useServerProjectRows(
    teamId,
    onSelect,
    toggleGroup,
  )
  const [dialog, setDialog] = useState<{
    teamId: string
    project: MemoryProject
    kind: 'edit' | 'select'
  }>()
  const start = useCallback(
    (project: MemoryProject, folder: string) => {
      setDialog(undefined)
      startNextTaskIn(teamId, folder, `${project.name} · ${projectName(folder)}`)
      onSelect('team.agent')
    },
    [teamId, onSelect],
  )

  const rows = useCallback(
    (tasks: Item[]) =>
      serverRows(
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
        ),
      ),
    [added, teamId, onSelect, toggleGroup, projects, start, serverRows],
  )
  const select = useCallback(
    (key: string) => {
      if (key === 'team.agent') startNextTaskIn(teamId, null)
      onSelect(key)
    },
    [teamId, onSelect],
  )

  const close = () => setDialog(undefined)
  const memoryModal =
    dialog?.teamId === teamId &&
    (dialog.kind === 'edit' ? (
      <ProjectEditor teamId={teamId} project={dialog.project} onClose={close} />
    ) : (
      <WorkingFolder
        project={dialog.project}
        onChoose={(folder) => start(dialog.project, folder)}
        onClose={close}
      />
    ))

  const modal = (
    <>
      {memoryModal}
      {serverModal}
    </>
  )

  return { rows, select, modal }
}

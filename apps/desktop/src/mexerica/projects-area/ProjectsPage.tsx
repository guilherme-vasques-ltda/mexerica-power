// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { placeTask } from '../projects/client'
import { useProjectsAreaEnabled, useServerProjects } from '../projects/queries'

import { GroupListView } from './GroupListView'
import { GroupView } from './GroupView'
import { groupTasks } from './model'
import { ProjectListView } from './ProjectListView'
import { useExternalTasks, useNativeTasks, useProjectArea } from './useAreaData'
import '../plugins/plugins.css'
import './projects-area.css'

import type { AreaTask } from './model'

type Props = {
  teamId: string
  /** `projectId`, or `projectId/groupId` (`loose` for tasks in no group). */
  filter: string | undefined
  onFilterChange: (filter: string) => void
  onOpenConversation: (sessionId: string) => void
  onOpenAgentChat: (prompt: string, options?: { send?: boolean }) => void
}

/** The Projects area, only where the server offers it; an older one keeps Tasks as it was. */
export function ProjectsPage(props: Props) {
  const enabled = useProjectsAreaEnabled(props.teamId)

  if (!enabled)
    return (
      <div className="projects-page">
        <p className="projects-empty">{t('Projects are not available on this server yet.')}</p>
      </div>
    )

  return <ProjectsArea {...props} />
}

/** Project → Group → Task, from the address: nothing, a project, or a project and a group. */
function ProjectsArea({
  teamId,
  filter,
  onFilterChange,
  onOpenConversation,
  onOpenAgentChat,
}: Props) {
  const projects = useServerProjects(teamId)
  const native = useNativeTasks(teamId)
  const external = useExternalTasks(teamId)
  const [projectId, groupKey] = (filter ?? '').split('/')
  const project = projects.find((item) => item.id === projectId)
  const { area, refetch } = useProjectArea(teamId, project?.id)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)

    return () => clearInterval(timer)
  }, [])

  const tasksOf = (id: string): AreaTask[] => [
    ...(native.get(id) ?? []),
    ...(external.byProject.get(id) ?? []),
  ]

  if (!project)
    return (
      <ProjectListView
        teamId={teamId}
        projects={projects}
        tasksOf={tasksOf}
        externalFailed={external.failed}
        onNavigate={onFilterChange}
      />
    )
  const views = groupTasks(tasksOf(project.id), area)
  const group = groupKey ? views.find((view) => (view.id ?? 'loose') === groupKey) : undefined

  if (!group)
    return (
      <GroupListView
        teamId={teamId}
        project={project}
        views={views}
        onChanged={refetch}
        onNavigate={onFilterChange}
      />
    )

  return (
    <GroupView
      teamId={teamId}
      project={project}
      group={group}
      views={views}
      now={now}
      onChanged={refetch}
      onNavigate={onFilterChange}
      onMove={(task, groupId) =>
        void placeTask(teamId, project.id, task.ref, groupId)
          .then(() => refetch())
          .catch((error: unknown) => toast.apiError(t('Could not move the task'), error))
      }
      onOpenConversation={onOpenConversation}
      onOpenAgentChat={onOpenAgentChat}
    />
  )
}

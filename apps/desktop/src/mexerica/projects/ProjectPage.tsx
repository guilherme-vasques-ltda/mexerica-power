// A project's page (MEP-500), opened from Tasks or a project's row: a new project, or one to
// change, with the saved project's sections.
import { useEffect } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { ownsProjectBot, projectPlaceFilter } from '../projects-area/home/address'

import { ProjectForm } from './ProjectForm'
import { ProjectPageFrame } from './PageFrame'
import { useProjectPageHome } from './page-home'
import { openProjectConversation, openProjectPage } from './project-page'
import { useProjectBotEnabled, useProjectsAreaEnabled, useServerProject } from './queries'

/** The page Projects shows for settings/new or settings/<id>: a new project, or one to change. */
export function ProjectPage({
  teamId,
  projectId,
  onNavigate,
}: {
  teamId: string
  projectId?: string
  /** To another address under Projects, in place of this one. */
  onNavigate: (filter: string) => void
}) {
  const { area, listed, onClose } = useProjectPageHome(teamId)
  const opens = useProjectsAreaEnabled(teamId)
  const created = (id: string) => {
    if (opens) openProjectConversation(teamId, id)
    else if (listed) openProjectPage(teamId, id)
    else onClose()
  }

  if (!projectId) return <ProjectForm {...{ teamId, area, onClose }} onCreated={created} />

  return (
    <SavedProject
      teamId={teamId}
      projectId={projectId}
      area={area}
      onClose={onClose}
      onNavigate={onNavigate}
    />
  )
}

function SavedProject({
  teamId,
  projectId,
  area,
  onClose,
  onNavigate,
}: {
  teamId: string
  projectId: string
  area: boolean
  onClose: () => void
  onNavigate: (filter: string) => void
}) {
  const userId = useCurrentUser()?.id
  const { project, loading } = useServerProject(teamId, projectId)
  const opens = useProjectsAreaEnabled(teamId)
  const hasBot = useProjectBotEnabled(teamId)
  // One that opens on its Bot keeps its settings there, over the chat.
  const inside = Boolean(project && opens && ownsProjectBot(project, userId, hasBot))

  useEffect(() => {
    if (inside) onNavigate(projectPlaceFilter(projectId, { screen: 'settings' }))
  }, [inside, onNavigate, projectId])

  if (inside) return null
  if (project)
    return (
      <ProjectForm
        key={project.id}
        teamId={teamId}
        project={project}
        area={area}
        onClose={onClose}
      />
    )

  return (
    <ProjectPageFrame area={area} trail={[{ label: t('Project settings') }]} onClose={onClose}>
      <p role="status" className="text-[13px] text-secondary">
        {loading ? t('Loading…') : t('This project is no longer available.')}
      </p>
    </ProjectPageFrame>
  )
}

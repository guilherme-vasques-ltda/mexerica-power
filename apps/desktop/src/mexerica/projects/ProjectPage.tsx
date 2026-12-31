// A project's page (MEP-500), opened from Tasks or a project's row: a new project, or one to
// change, with the saved project's sections.
import { t } from '../../i18n'

import { ProjectForm } from './ProjectForm'
import { ProjectPageFrame } from './PageFrame'
import { useProjectPageHome } from './page-home'
import { openProjectConversation, openProjectPage } from './project-page'
import { useProjectsAreaEnabled, useServerProject } from './queries'

/** The page Projects shows for settings/new or settings/<id>: a new project, or one to change. */
export function ProjectPage({ teamId, projectId }: { teamId: string; projectId?: string }) {
  const { area, listed, onClose } = useProjectPageHome(teamId)
  const opens = useProjectsAreaEnabled(teamId)
  const created = (id: string) => {
    if (opens) openProjectConversation(teamId, id)
    else if (listed) openProjectPage(teamId, id)
    else onClose()
  }

  if (!projectId) return <ProjectForm {...{ teamId, area, onClose }} onCreated={created} />

  return <SavedProject teamId={teamId} projectId={projectId} area={area} onClose={onClose} />
}

function SavedProject({
  teamId,
  projectId,
  area,
  onClose,
}: {
  teamId: string
  projectId: string
  area: boolean
  onClose: () => void
}) {
  const { project, loading } = useServerProject(teamId, projectId)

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

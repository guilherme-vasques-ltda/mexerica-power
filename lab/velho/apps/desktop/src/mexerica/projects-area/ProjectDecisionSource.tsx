import { ProjectNotes } from '../projects/ProjectNotes'
import { useCapability, useServerProjects } from '../projects/queries'
import { t } from '../../i18n'
import { DecisionExplorer } from '../projects/DecisionExplorer'

import { Crumbs } from './dialogs'

export function ProjectDecisionSource({
  teamId,
  userId,
  projectId,
  decisionId,
  onFilterChange,
}: {
  teamId: string
  userId: string
  projectId: string
  decisionId: string
  onFilterChange: (filter: string) => void
}) {
  const project = useServerProjects(teamId).find((item) => item.id === projectId)
  const wiki = useCapability(teamId, 'projectWiki')

  return (
    <div className="projects-page">
      <Crumbs project={project} group={t('Wiki')} onNavigate={onFilterChange} />
      <header className="projects-head">
        <h1>{t('Wiki')}</h1>
      </header>
      <div className="project-home-stack">
        <DecisionExplorer
          key={JSON.stringify([teamId, userId, projectId, decisionId])}
          teamId={teamId}
          userId={userId}
          initialProject={projectId}
          initialDecision={decisionId}
          fixedProject
          atSource
        />
        {wiki && !decisionId && <ProjectNotes teamId={teamId} projectId={projectId} />}
      </div>
    </div>
  )
}

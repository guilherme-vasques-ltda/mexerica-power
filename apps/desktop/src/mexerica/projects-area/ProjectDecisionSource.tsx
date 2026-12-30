import { ProjectNotes } from '../projects/ProjectNotes'
import { useCapability } from '../projects/queries'
import { t } from '../../i18n'
import { DecisionExplorer } from '../projects/DecisionExplorer'

export function ProjectDecisionSource({
  teamId,
  userId,
  projectId,
  decisionId,
}: {
  teamId: string
  userId: string
  projectId: string
  decisionId: string
}) {
  const wiki = useCapability(teamId, 'projectWiki')

  return (
    <section className="project-home-scroll">
      <div className="project-home-stack">
        <h2>{t('Wiki')}</h2>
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
    </section>
  )
}

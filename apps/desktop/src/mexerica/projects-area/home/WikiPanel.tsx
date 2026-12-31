import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { DecisionExplorer } from '../../projects/DecisionExplorer'
import { ProjectNotes } from '../../projects/ProjectNotes'
import { useCapability, useProjectNotesEnabled } from '../../projects/queries'
import { WikiSettings } from '../wiki'

/** What people keep about the project. It is theirs to read: the project's Bot does not get it. */
export function WikiPanel({ teamId, projectId }: { teamId: string; projectId: string }) {
  const keepsNotes = useProjectNotesEnabled(teamId)
  const userId = useCurrentUser()?.id ?? ''
  const decisions = useCapability(teamId, 'decisions')

  return (
    <div className="project-home-stack">
      <WikiSettings teamId={teamId} projectId={projectId} />
      {keepsNotes && (
        <p className="project-home-note">
          {t('The project’s Bot does not read these notes on its own.')}
        </p>
      )}
      {decisions && userId && (
        <DecisionExplorer
          teamId={teamId}
          userId={userId}
          initialProject={projectId}
          fixedProject
          atSource
        />
      )}
      {keepsNotes ? (
        <ProjectNotes
          key={JSON.stringify([teamId, projectId])}
          teamId={teamId}
          projectId={projectId}
        />
      ) : (
        <p className="project-home-note">{t('Nothing saved yet.')}</p>
      )}
    </div>
  )
}

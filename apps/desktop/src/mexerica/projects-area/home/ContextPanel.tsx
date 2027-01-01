import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'
import { PROJECT_LIMITS } from '../../projects/contract'
import { useProjectRulesEnabled } from '../../projects/queries'

import { RulesPanel } from './RulesPanel'

import type { ServerProject } from '../../projects/contract'
import type { ProjectEditing } from './useProjectEdits'

/** What every Agent of the project is told: its instructions and its rules. */
export function ContextPanel({
  teamId,
  project,
  ruleId,
  editing,
  onRule,
}: {
  teamId: string
  project: ServerProject
  /** The rule open on its own. */
  ruleId?: string
  editing: ProjectEditing
  onRule: (ruleId?: string) => void
}) {
  const keepsRules = useProjectRulesEnabled(teamId)
  const { draft, change, saving } = editing

  return (
    <div className="project-home-stack">
      {!ruleId && (
        <label className="block">
          <span className="font-medium">{t('Project instructions')}</span>
          <span className="project-home-note block">
            {t('Every Bot of the project follows this text in each request.')}
          </span>
          <textarea
            rows={6}
            maxLength={PROJECT_LIMITS.instructions}
            className={`${fieldClass} mt-1.5 w-full resize-y p-2.5`}
            disabled={!project.canEdit || saving}
            value={draft.instructions}
            placeholder={t('Goal, deadline, what to avoid')}
            onChange={(event) => change({ instructions: event.target.value })}
          />
        </label>
      )}
      {keepsRules && (
        <div className="project-home-rules">
          {!ruleId && <h3>{t('Rules')}</h3>}
          <RulesPanel teamId={teamId} project={project} ruleId={ruleId} onOpen={onRule} />
        </div>
      )}
    </div>
  )
}

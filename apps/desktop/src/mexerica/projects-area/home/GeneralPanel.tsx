import { LayoutList, Users } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'
import { CategoryField } from '../../projects/CategoryField'
import { PROJECT_LIMITS } from '../../projects/contract'
import { DriveFolderStays } from '../../projects/DriveFolderField'
import { visibilityOptions } from '../../projects/new/visibility-options'
import { VisibilityRadios } from '../../projects/new/VisibilityRadios'
import { useProjectCategoriesEnabled } from '../../projects/queries'
import { useRemoveProject } from '../../projects/useRemoveProject'
import { WorkflowsEntry } from '../workflows/WorkflowsEntry'

import type { ServerProject } from '../../projects/contract'
import type { ProjectEditing } from './useProjectEdits'
import type { ReactNode } from 'react'

/** The project's name, who sees it, and what is done with it as a whole. */
export function GeneralPanel({
  teamId,
  project,
  editing,
  actions,
  onGroups,
  onRemoved,
}: {
  teamId: string
  project: ServerProject
  editing: ProjectEditing
  actions?: ReactNode
  onGroups: () => void
  onRemoved: () => void
}) {
  const { draft, change, saving } = editing
  const [choosing, setChoosing] = useState(false)
  const categories = useProjectCategoriesEnabled(teamId)
  const removal = useRemoveProject(teamId, project, onRemoved)
  const seen = visibilityOptions().find(({ value }) => value === draft.visibility)
  const disabled = !project.canEdit || saving || removal.pending

  return (
    <>
      <fieldset disabled={disabled} className="project-home-stack">
        <label className="block space-y-1.5">
          <span className="font-medium">{t('Name')}</span>
          <input
            className={`${fieldClass} h-9 w-full px-3`}
            maxLength={PROJECT_LIMITS.name}
            value={draft.name}
            onChange={(event) => change({ name: event.target.value })}
          />
        </label>
        {categories && (
          <CategoryField
            category={draft.category === undefined ? project.category : draft.category}
            disabled={disabled}
            onChange={(category) => change({ category })}
          />
        )}
        {choosing ? (
          <VisibilityRadios
            teamId={teamId}
            visibility={draft.visibility}
            memberIds={draft.memberIds}
            onChange={change}
          />
        ) : (
          <div>
            <p className="font-medium">{t('Who sees it')}</p>
            <div className="flex items-center gap-3 py-1.5">
              <Users aria-hidden className="size-4 shrink-0 text-secondary" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{seen?.label}</span>
                <span className="project-home-note block">{seen?.text}</span>
              </span>
              {project.canEdit && (
                <Button size="sm" variant="secondary" onClick={() => setChoosing(true)}>
                  {t('Change')}
                </Button>
              )}
            </div>
          </div>
        )}
        <DriveFolderStays project={project} draft={draft} />
        {project.visibility === 'private' && draft.visibility !== 'private' && (
          <p role="status" className="project-home-note">
            {t(
              'While others see the project, the conversation with its Bot is put away. It comes back when only you see it.',
            )}
          </p>
        )}
      </fieldset>
      <div className="project-settings-more">
        <Button size="sm" variant="secondary" onClick={onGroups}>
          <LayoutList aria-hidden className="size-3.5" />
          {t('Groups')}
        </Button>
        <WorkflowsEntry teamId={teamId} projectId={project.id} />
        {actions}
        {project.canEdit && (
          <Button
            size="sm"
            variant="ghost"
            className="ms-auto text-status-danger"
            disabled={disabled}
            onClick={removal.ask}
          >
            {t('Delete project')}
          </Button>
        )}
      </div>
      {removal.dialog}
    </>
  )
}

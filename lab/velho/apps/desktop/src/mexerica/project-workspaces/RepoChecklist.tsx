import { Checkbox } from '../../components/ui/checkbox.tsx'
import { t } from '../../i18n/index.ts'

import { toggleRepo } from './repo-selection.ts'

import type { WorkspaceSelection } from './contract.ts'
import type { ProjectRepository } from './repo-selection.ts'

/** One box per repository in the project folder, for a multi-repository isolated copy. */
export function RepoChecklist({
  repositories,
  selection,
  disabled,
  onSelect,
}: {
  repositories: ProjectRepository[]
  selection: Extract<WorkspaceSelection, { mode: 'worktree' }>
  disabled?: boolean
  onSelect: (selection: WorkspaceSelection) => void
}) {
  const checked = new Set(selection.repos ?? [])

  return (
    <fieldset className="flex basis-full flex-col gap-1.5 pl-5">
      <legend className="mb-1 text-[12px] text-secondary">
        {t('Folders to include in the copy')}
      </legend>
      {repositories.map((repo) => (
        <div key={repo.name} className="flex items-center gap-2 text-[12px]">
          <Checkbox
            aria-label={repo.name}
            checked={checked.has(repo.name)}
            disabled={disabled}
            onCheckedChange={(next) => onSelect(toggleRepo(selection, repo.name, next))}
          />
          <span className="text-main">{repo.name}</span>
          <span className="text-tertiary">{t('From {branch}', { branch: repo.branch })}</span>
        </div>
      ))}
    </fieldset>
  )
}

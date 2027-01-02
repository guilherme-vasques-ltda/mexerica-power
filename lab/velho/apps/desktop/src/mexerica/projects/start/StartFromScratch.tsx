import { useId } from 'react'

import { Checkbox } from '../../../components/ui/checkbox'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'

import { GithubRepoOptions } from './GithubRepoOptions'

export type StartChoice = {
  enabled: boolean
  repoName: string
  repoEdited: boolean
  createGithub: boolean
  githubTouched: boolean
  owner: string
  isPublic: boolean
  understood: boolean
}

export function StartFromScratch({
  teamId,
  value,
  onChange,
}: {
  teamId: string
  value: StartChoice
  onChange: (patch: Partial<StartChoice>) => void
}) {
  const nameId = useId()

  return (
    <div className="space-y-3 border-t border-line-control/60 pt-3">
      <label className="flex items-center gap-2">
        <Checkbox
          checked={value.enabled}
          onCheckedChange={(checked) => onChange({ enabled: checked })}
        />
        <span className="font-medium text-main">{t('Start from scratch')}</span>
      </label>
      {value.enabled && (
        <div className="space-y-3">
          <label htmlFor={nameId} className="block space-y-1">
            {t('Repository name')}
            <input
              id={nameId}
              aria-label={t('Repository name')}
              className={`${fieldClass} h-9 w-full px-3`}
              maxLength={100}
              value={value.repoName}
              placeholder="my-project"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => onChange({ repoName: event.target.value, repoEdited: true })}
            />
            <span className="block text-[12px] text-tertiary">
              {t('Use letters, numbers, dots, dashes and underscores.')}
            </span>
          </label>
          <GithubRepoOptions
            teamId={teamId}
            mode="start"
            createGithub={value.createGithub}
            onCreateGithubChange={(next) => onChange({ createGithub: next, githubTouched: true })}
            owner={value.owner}
            onOwnerChange={(next) => onChange({ owner: next, githubTouched: true })}
            isPublic={value.isPublic}
            onPublicChange={(next) => onChange({ isPublic: next, githubTouched: true })}
            understood={value.understood}
            onUnderstoodChange={(next) => onChange({ understood: next })}
          />
        </div>
      )}
    </div>
  )
}

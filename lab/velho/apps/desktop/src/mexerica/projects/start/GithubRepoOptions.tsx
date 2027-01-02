import { Checkbox } from '../../../components/ui/checkbox'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

import { useGithubOwners } from './useGithubOwners'

export function GithubRepoOptions({
  teamId,
  mode,
  createGithub,
  onCreateGithubChange,
  owner,
  onOwnerChange,
  isPublic,
  onPublicChange,
  understood,
  onUnderstoodChange,
}: {
  teamId: string
  mode: 'start' | 'publish'
  createGithub: boolean
  onCreateGithubChange?: (next: boolean) => void
  owner: string
  onOwnerChange: (next: string) => void
  isPublic: boolean
  onPublicChange: (next: boolean) => void
  understood: boolean
  onUnderstoodChange: (next: boolean) => void
}) {
  const owners = useGithubOwners(teamId)
  const shown = mode === 'publish' || createGithub || isPublic

  if (owners.length === 0) return null
  const activeOwner = owner || owners[0]?.accountLogin || ''

  return (
    <div className="space-y-2">
      {mode === 'start' && (
        <div className="space-y-1">
          <label className="flex items-center gap-2">
            <Checkbox
              checked={createGithub}
              onCheckedChange={(checked) => {
                onCreateGithubChange?.(checked)
                if (checked) {
                  onPublicChange(false)
                  onUnderstoodChange(false)
                } else onPublicChange(false)
              }}
            />
            <span>{t('Create a repository on GitHub')}</span>
          </label>
          <p className="text-[12px] text-tertiary">
            {t('It stays private unless you choose Public.')}
          </p>
        </div>
      )}
      {shown && (
        <>
          <label className="block space-y-1 text-[12px] text-secondary">
            {t('Owner')}
            <AppSelect
              ariaLabel={t('Owner')}
              value={activeOwner}
              onValueChange={onOwnerChange}
              options={owners.map((item) => ({
                value: item.accountLogin,
                label: item.accountLogin,
              }))}
            />
          </label>
          <label className="flex items-center gap-2">
            <Checkbox
              checked={isPublic}
              onCheckedChange={(checked) => {
                const next = checked

                if (next && mode === 'start' && !createGithub) onCreateGithubChange?.(true)
                onPublicChange(next)
                if (!next) onUnderstoodChange(false)
              }}
            />
            <span>{t('Public')}</span>
          </label>
          {isPublic && (
            <>
              <p className="text-[12px] text-status-warning">
                {t('Anyone on the internet will see this repository.')}
              </p>
              <label className="flex items-center gap-2">
                <Checkbox checked={understood} onCheckedChange={onUnderstoodChange} />
                <span>{t('I understand')}</span>
              </label>
            </>
          )}
        </>
      )}
    </div>
  )
}

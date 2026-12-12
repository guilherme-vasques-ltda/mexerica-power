import { useQuery } from '@tanstack/react-query'
import { FolderGit2, Trash2 } from 'lucide-react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { PROJECT_LIMITS } from './contract'

import type { ProjectRepo } from './contract'

type Choice = { fullName: string; defaultBranch: string }

/** Every repository the team's GitHub App installations reach, to pick from. */
function useTeamRepositories(teamId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...queryKeys.team(teamId), 'mexerica-projects', 'github-repositories'],
      queryFn: async (): Promise<Choice[]> => {
        const installations = await api.atlasListGithubInstallations(teamId)
        const lists = await Promise.all(
          installations.map((item) =>
            api.atlasListGithubRepositories(teamId, item.installationId).catch(() => []),
          ),
        )

        return lists
          .flat()
          .filter((repo) => !repo.archived)
          .map((repo) => ({ fullName: repo.fullName, defaultBranch: repo.defaultBranch ?? 'main' }))
          .sort((a, b) => a.fullName.localeCompare(b.fullName))
      },
      staleTime: 60_000,
      enabled,
    },
    queryClient,
  )
}

/** A project's repositories, one branch each, and a picker for the rest the team reaches. */
export function RepoList({
  teamId,
  editable,
  repos,
  onChange,
}: {
  teamId: string
  editable: boolean
  repos: ProjectRepo[]
  onChange: (repos: ProjectRepo[]) => void
}) {
  const repositories = useTeamRepositories(teamId, editable)
  const listed = new Set(repos.map((repo) => repo.fullName.toLowerCase()))
  const choices = (repositories.data ?? []).filter(
    (repo) => !listed.has(repo.fullName.toLowerCase()),
  )
  let placeholder = t('Link a GitHub repository')

  if (repositories.isLoading) placeholder = t('Loading repositories…')
  else if (!choices.length)
    placeholder = t('No more repositories. Connect GitHub in Settings to see more.')

  return (
    <div className="space-y-1.5">
      <div className="font-medium">{t('GitHub repositories')}</div>
      {repos.map((repo, index) => (
        <div
          key={repo.fullName}
          className="flex items-center gap-2 rounded-lg bg-surface-sunken px-2.5 py-1.5"
        >
          <FolderGit2 className="size-4 shrink-0 text-secondary" />
          <span title={repo.fullName} className="min-w-0 flex-1 truncate text-[12px]">
            {repo.fullName}
          </span>
          <input
            aria-label={t('Branch of {repo}', { repo: repo.fullName })}
            className={`${fieldClass} h-7 w-36 px-2 text-[12px]`}
            maxLength={200}
            value={repo.branch}
            onChange={(event) =>
              onChange(
                repos.map((item, i) =>
                  i === index ? { ...item, branch: event.target.value.trim() } : item,
                ),
              )
            }
          />
          {editable && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('Remove {repo}', { repo: repo.fullName })}
              onClick={() => onChange(repos.filter((_, i) => i !== index))}
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
      ))}
      {editable && repos.length < PROJECT_LIMITS.repos && (
        <AppSelect
          value=""
          ariaLabel={t('Link a GitHub repository')}
          placeholder={placeholder}
          disabled={!choices.length}
          options={choices.map((repo) => ({ value: repo.fullName, label: repo.fullName }))}
          onValueChange={(fullName) => {
            const picked = choices.find((repo) => repo.fullName === fullName)

            if (picked) onChange([...repos, { fullName, branch: picked.defaultBranch }])
          }}
        />
      )}
    </div>
  )
}

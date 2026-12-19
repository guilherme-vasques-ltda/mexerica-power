import { useQuery } from '@tanstack/react-query'
import { FolderGit2, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '../../components/ui/combobox'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { foldForSearch } from '../search/inboxMatch'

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
            className={`${fieldClass} h-7 !w-36 shrink-0 px-2 text-[12px]`}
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
        <RepoPicker
          placeholder={placeholder}
          choices={choices}
          onPick={(picked) =>
            onChange([...repos, { fullName: picked.fullName, branch: picked.defaultBranch }])
          }
        />
      )}
    </div>
  )
}

/** Whether a repository's name holds what the person typed, whatever the accents or capitals. */
const repoMatches = (fullName: string, query: string) =>
  foldForSearch(fullName).includes(foldForSearch(query))

/** A list of repositories to link, with a search field on top that narrows it as one types. */
function RepoPicker({
  placeholder,
  choices,
  onPick,
}: {
  placeholder: string
  choices: Choice[]
  onPick: (repo: Choice) => void
}) {
  const [query, setQuery] = useState('')

  return (
    <Combobox
      items={choices.map((repo) => repo.fullName)}
      value={null}
      inputValue={query}
      onInputValueChange={setQuery}
      onOpenChange={(open) => !open && setQuery('')}
      filter={repoMatches}
      disabled={!choices.length}
      autoHighlight
      onValueChange={(fullName) => {
        const picked = choices.find((repo) => repo.fullName === fullName)

        if (picked) onPick(picked)
        setQuery('')
      }}
    >
      <ComboboxTrigger aria-label={t('Link a GitHub repository')} className="text-tertiary">
        {placeholder}
      </ComboboxTrigger>
      <ComboboxContent>
        <div className="border-b border-line-control/60 px-2 py-1.5">
          <ComboboxInput
            aria-label={t('Search repositories')}
            placeholder={t('Search repositories')}
            showTrigger={false}
            variant="ghost"
            endAdornment={<Search aria-hidden className="mr-2 size-4 shrink-0 text-tertiary" />}
          />
        </div>
        <ComboboxEmpty role="status" className="px-3 empty:hidden">
          {t('No repositories match “{query}”', { query: query.trim() })}
        </ComboboxEmpty>
        <ComboboxList aria-label={t('GitHub repositories')} className="p-1">
          {(fullName: string) => (
            <ComboboxItem key={fullName} value={fullName} className="rounded-md">
              {fullName}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

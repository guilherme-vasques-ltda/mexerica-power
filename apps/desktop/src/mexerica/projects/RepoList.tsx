import { useQuery } from '@tanstack/react-query'
import { FolderGit2, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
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
import { LoadFailed } from '../../views/settings/shared'
import { foldForSearch } from '../search/inboxMatch'

import { PROJECT_LIMITS } from './contract'
import { useReposForBotsEnabled } from './queries'
import { usedWithBots } from './repo-entry'

import type { ProjectRepo } from './contract'

type Choice = { fullName: string; defaultBranch: string }

/** The app was taken out of that GitHub account, or an administrator keeps it from this person: reading it again answers the same. */
const NOTHING_TO_RETRY = new Set([
  'github_installation_not_found',
  'github_installation_access_denied',
])

/** Every repository the team's GitHub App installations reach, to pick from, and whether some could not be read. */
function useTeamRepositories(teamId: string, enabled: boolean) {
  const read = useQuery(
    {
      queryKey: [...queryKeys.team(teamId), 'mexerica-projects', 'github-repositories'],
      queryFn: async (): Promise<{ choices: Choice[]; failed: boolean }> => {
        const installations = await api.atlasListGithubInstallations(teamId)
        let failed = false
        const lists = await Promise.all(
          installations.map((item) =>
            api.atlasListGithubRepositories(teamId, item.installationId).catch((error: unknown) => {
              if (!NOTHING_TO_RETRY.has(parseAtlasError(error).code ?? '')) failed = true

              return []
            }),
          ),
        )
        const choices = lists
          .flat()
          .filter((repo) => !repo.archived)
          .map((repo) => ({ fullName: repo.fullName, defaultBranch: repo.defaultBranch ?? 'main' }))
          .sort((a, b) => a.fullName.localeCompare(b.fullName))

        return { choices, failed }
      },
      staleTime: 60_000,
      enabled,
    },
    queryClient,
  )

  return {
    choices: read.data?.choices ?? [],
    loading: read.isLoading,
    // Offline the read waits for the network (paused), and runs on its own once it is back.
    failed: read.isError || read.isPaused || read.data?.failed === true,
    retry: () => void read.refetch(),
  }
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
  const toggle = useReposForBotsEnabled(teamId)
  const change = (index: number, patch: Partial<ProjectRepo>) =>
    onChange(repos.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  const listed = new Set(repos.map((repo) => repo.fullName.toLowerCase()))
  const choices = repositories.choices.filter((repo) => !listed.has(repo.fullName.toLowerCase()))
  const linking = editable && repos.length < PROJECT_LIMITS.repos
  let placeholder = t('Link a GitHub repository')

  if (repositories.loading) placeholder = t('Loading repositories…')
  else if (!choices.length)
    placeholder = t('No more repositories. Connect GitHub in Settings to see more.')

  return (
    <div id="project-section-repositories" tabIndex={-1} className="space-y-1.5 focus:outline-none">
      <div className="font-medium">{t('GitHub repositories')}</div>
      {toggle && repos.length > 0 && (
        <p className="text-[12px] text-secondary">
          {t(
            'Choose which ones the project’s tasks and Bots work on. Turning one off keeps it linked and keeps its folder.',
          )}
        </p>
      )}
      {repos.map((repo, index) => (
        <div
          key={repo.fullName}
          className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-sunken px-2.5 py-1.5"
        >
          <span className="flex min-w-0 grow basis-48 items-center gap-2">
            <FolderGit2 className="size-4 shrink-0 text-secondary" />
            <span title={repo.fullName} className="min-w-0 text-[12px] [overflow-wrap:anywhere]">
              {repo.fullName}
            </span>
          </span>
          <div className="ms-auto flex items-center gap-2">
            <input
              aria-label={t('Branch of {repo}', { repo: repo.fullName })}
              className={`${fieldClass} h-7 !w-36 shrink-0 px-2 text-[12px]`}
              maxLength={200}
              value={repo.branch}
              onChange={(event) => change(index, { branch: event.target.value.trim() })}
            />
            {toggle && (
              <Switch
                checked={usedWithBots(repo)}
                disabled={!editable}
                label={t('Use {repo} with Bots', { repo: repo.fullName })}
                onChange={(on) => change(index, { useWithBots: on })}
              />
            )}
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
        </div>
      ))}
      {toggle && !repos.every(usedWithBots) && (
        <p role="note" className="text-[12px] text-secondary">
          {t(
            'Tasks and Bots stop getting the repositories turned off from Mexerica. This does not block files or accounts they already reach on a computer.',
          )}
        </p>
      )}
      {linking && (choices.length > 0 || !repositories.failed) && (
        <RepoPicker
          placeholder={placeholder}
          choices={choices}
          onPick={(picked) =>
            onChange([...repos, { fullName: picked.fullName, branch: picked.defaultBranch }])
          }
        />
      )}
      {linking && repositories.failed && (
        <LoadFailed message={t("Couldn't load from GitHub")} onRetry={repositories.retry} />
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

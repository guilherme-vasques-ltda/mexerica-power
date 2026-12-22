// Every project of the team in one list to manage (MEP-1293): from Projects, from Settings and
// from a project's page, the same records the Tasks list shows.
import { ChevronRight, FolderGit2, Lock, Plus, Search, Users } from 'lucide-react'
import { useId, useState } from 'react'

import { chatTime } from '../../components/sidebar/chat-preview'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { LoadFailed } from '../../views/settings/shared'

import { CATEGORY_CHOICES } from './category-contract'
import { categoryLabel, categoryOptions } from './category-labels'
import { openProjectPage } from './project-page'
import { matchingProjects } from './project-search'
import { usedWithBots } from './repo-entry'
import { useManagedProjects, useProjectCategoriesEnabled } from './queries'

import type { CategoryChoice } from './category-contract'
import type { ProjectRepo, ProjectVisibility, ServerProject } from './contract'

/** What each team's search held, so coming back from a project finds the list as it was left. */
const searches = new Map<string, string>()

function visibilityLabel(visibility: ProjectVisibility) {
  if (visibility === 'private') return t('Only me')
  if (visibility === 'members') return t('People I choose')

  return t('Everyone in the team')
}

function reposLabel(repos: ProjectRepo[]) {
  const names = repos.map((repo) => repo.fullName)
  const off = repos.filter((repo) => !usedWithBots(repo)).length
  const listed =
    names.length === 1
      ? (names[0] ?? '')
      : t('{count} repositories: {names}', { count: names.length, names: names.join(', ') })

  if (names.length === 0) return t('No repositories')

  return off ? `${t('{count} off for Bots', { count: off })} · ${listed}` : listed
}

/** The list of projects to manage: search, open one, or start a new one. */
export function ProjectManagement({
  teamId,
  embedded = false,
}: {
  teamId: string
  embedded?: boolean
}) {
  const { projects, loading, failed, retry } = useManagedProjects(teamId)
  const categoriesEnabled = useProjectCategoriesEnabled(teamId)
  const filterId = useId()
  const [category, setCategory] = useState<CategoryChoice | undefined>()
  const [query, setQuery] = useState(() => searches.get(teamId) ?? '')
  const search = (value: string) => {
    searches.set(teamId, value)
    setQuery(value)
  }
  const shown = matchingProjects(projects, query, categoriesEnabled ? category : undefined)
  const Heading = embedded ? 'h2' : 'h1'

  return (
    <div className={embedded ? '' : 'min-h-0 flex-1 overflow-y-auto scrollbar-thin'}>
      <div className={embedded ? '' : 'mx-auto w-full max-w-[880px] px-6 pt-8 pb-10'}>
        <header className="mb-5 flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <Heading tabIndex={-1} className="text-[22px] font-semibold text-main">
              {t('Projects')}
            </Heading>
            <p className="text-[13px] text-secondary">
              {t('Manage each project’s repositories, rules and who sees it.')}
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => openProjectPage(teamId)}>
            <Plus className="size-3.5" aria-hidden />
            {t('New project')}
          </Button>
        </header>
        {projects.length > 0 && (
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <label className="relative block min-w-48 flex-1">
              <span className="sr-only">{t('Search projects')}</span>
              <Search
                className="pointer-events-none absolute top-1/2 start-2.5 size-3.5 -translate-y-1/2 text-tertiary"
                aria-hidden
              />
              <input
                type="search"
                className={`${fieldClass} h-9 w-full pe-3 ps-8 text-[13px]`}
                placeholder={t('Search projects')}
                value={query}
                onChange={(event) => search(event.target.value)}
              />
            </label>
            {categoriesEnabled && (
              <div className="w-full space-y-1 sm:w-56">
                <label htmlFor={filterId} className="text-[12px] text-secondary">
                  {t('Category')}
                </label>
                <AppSelect
                  id={filterId}
                  value={category ?? 'all'}
                  options={[{ value: 'all', label: t('All categories') }, ...categoryOptions()]}
                  triggerClassName="w-full"
                  onValueChange={(value) =>
                    setCategory(CATEGORY_CHOICES.find((choice) => choice === value))
                  }
                />
              </div>
            )}
          </div>
        )}
        {loading && (
          <p role="status" className="text-[13px] text-secondary">
            {t('Loading…')}
          </p>
        )}
        {failed && !loading && (
          <LoadFailed message={t('Could not load the projects.')} onRetry={retry} />
        )}
        {!loading && !failed && projects.length === 0 && (
          <div className="rounded-lg border border-line-control px-5 py-8 text-center">
            <p className="text-[13px] text-secondary">{t('No projects yet.')}</p>
            <Button className="mt-3" size="sm" onClick={() => openProjectPage(teamId)}>
              {t('Create project')}
            </Button>
          </div>
        )}
        {projects.length > 0 && shown.length === 0 && (
          <p role="status" className="text-[13px] text-secondary">
            {t('No project found.')}
          </p>
        )}
        {shown.length > 0 && (
          <ul
            aria-label={t('Projects')}
            className="divide-y divide-line-control overflow-hidden rounded-lg border border-line-control"
          >
            {shown.map((project) => (
              <li key={project.id}>
                <ProjectRow
                  project={project}
                  showCategory={categoriesEnabled}
                  onOpen={() => openProjectPage(teamId, project.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function ProjectRow({
  project,
  showCategory,
  onOpen,
}: {
  project: ServerProject
  showCategory: boolean
  onOpen: () => void
}) {
  const changed = project.updatedAt ? chatTime(project.updatedAt) : undefined
  const Who = project.visibility === 'team' ? Users : Lock

  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-state-hover focus-visible:bg-state-hover focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-line-focus"
    >
      <FolderGit2 className="size-4 shrink-0 text-secondary" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-[13px] font-medium text-main">
          <span className="truncate">{project.name}</span>
          {!project.canEdit && (
            <span className="shrink-0 rounded border border-line-control px-1.5 text-[11px] font-normal text-secondary">
              {t('Read only')}
            </span>
          )}
        </span>{' '}
        <span className="flex flex-wrap items-baseline gap-x-2 text-[12px] text-secondary">
          {showCategory && (
            <bdi className="max-w-full truncate font-medium">{categoryLabel(project.category)}</bdi>
          )}
          {showCategory && <span aria-hidden="true"> · </span>}
          {showCategory && ' '}
          <span className="min-w-0 flex-1 truncate">{reposLabel(project.repos)}</span>
        </span>
      </span>
      <span className="hidden w-44 shrink-0 items-center gap-1.5 text-[12px] text-secondary sm:flex">
        <Who className="size-3.5" aria-hidden />
        {visibilityLabel(project.visibility)}
      </span>
      <span className="w-20 shrink-0 text-right text-[12px] text-tertiary">
        {changed && <span title={t('Last change')}>{changed}</span>}
      </span>
      <ChevronRight className="size-4 shrink-0 text-tertiary" aria-hidden />
    </button>
  )
}

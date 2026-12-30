// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQueries } from '@tanstack/react-query'
import { ChevronRight, FolderGit2, Plus, Settings2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { loadArea } from '../projects/client'
import { openProjectPage } from '../projects/project-page'

import { CatalogStatus } from './CatalogStatus'
import { countText } from './labels'
import { countStates } from './model'
import { areaKeys } from './useAreaData'

import type { ServerProject } from '../projects/contract'
import type { ProjectCatalog } from '../projects/queries'
import type { AreaTask } from './model'

/** Every project in a line: how many groups, how much is going on, how much waits for the person. */
export function ProjectListView({
  teamId,
  projects,
  catalog,
  tasksOf,
  externalFailed,
  onNavigate,
  onManage,
}: {
  teamId: string
  projects: ServerProject[]
  /** Whether the list was read at all; without it, `projects` is the whole list. */
  catalog?: ProjectCatalog
  tasksOf: (projectId: string) => AreaTask[]
  externalFailed: boolean
  onNavigate: (filter: string) => void
  /** Opens the list that manages every project, where the server has it. */
  onManage?: () => void
}) {
  const unread = catalog?.loading || catalog?.failed
  const userId = useCurrentUser()?.id ?? ''
  const areas = useQueries(
    {
      queries: projects.map((item) => ({
        queryKey: areaKeys.area(teamId, userId, item.id),
        queryFn: () => loadArea(teamId, item.id),
        enabled: Boolean(userId),
        staleTime: 30_000,
      })),
    },
    queryClient,
  )

  return (
    <div className="projects-page">
      <header className="projects-head">
        <h1>{t('Projects')}</h1>
        <span className="projects-head-actions">
          {!unread && (
            <span className="text-sm text-tertiary">
              {projects.length === 1
                ? t('1 project')
                : t('{count} projects', { count: projects.length })}
            </span>
          )}
          {onManage && (
            <Button size="sm" variant="secondary" onClick={onManage}>
              <Settings2 className="size-3.5" aria-hidden />
              {t('Manage')}
            </Button>
          )}
        </span>
      </header>
      {catalog && <CatalogStatus catalog={catalog} />}
      {!unread && projects.length === 0 && (
        <div className="projects-empty space-y-2">
          <p>{t('No projects yet.')}</p>
          <Button size="sm" variant="secondary" onClick={() => openProjectPage(teamId)}>
            <Plus className="size-3.5" aria-hidden />
            {t('New project')}
          </Button>
        </div>
      )}
      <div className="projects-card">
        {projects.map((item, index) => {
          const counts = countStates(tasksOf(item.id))
          const groups = areas[index]?.data?.groups.length ?? 0

          return (
            <button
              key={item.id}
              type="button"
              className="projects-row"
              onClick={() => onNavigate(item.id)}
            >
              <span className="projects-icon">
                <FolderGit2 aria-hidden className="size-5" />
              </span>
              <span className="projects-row-main">
                <strong>{item.name}</strong>
                <span className="projects-row-meta">
                  {groups > 0 && (
                    <span>
                      {groups === 1 ? t('1 group') : t('{count} groups', { count: groups })}
                    </span>
                  )}
                  {counts.working > 0 && <span>{countText('working', counts.working)}</span>}
                  {counts.waiting > 0 && (
                    <span data-urgent>{countText('waiting', counts.waiting)}</span>
                  )}
                </span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary" />
            </button>
          )
        })}
      </div>
      {externalFailed && (
        <p className="projects-note">{t('Could not read the linked Capy project right now.')}</p>
      )}
    </div>
  )
}

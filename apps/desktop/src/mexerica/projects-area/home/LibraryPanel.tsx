// What a project's Agents work on: its repositories, what was delivered, the Drive folder and where it
// all sits on each computer. Changing them stays on the project's page.
import { useQuery } from '@tanstack/react-query'
import { FileText, Plus } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { DriveFolderField } from '../../projects/DriveFolderField'
import { openProjectPage } from '../../projects/project-page'
import { ProjectFolders } from '../../projects/ProjectFolders'
import { refreshProjects } from '../../projects/queries'
import { useFolderSection } from '../../projects/useProjectSections'
import { statusLabel } from '../deliverables/labels'
import { openDeliverablesPage } from '../deliverables/navigation'
import { deliverablesListQuery, useDeliverablesEnabled } from '../deliverables/queries'

import type { ServerProject } from '../../projects/contract'

/** The latest deliverables shown before the way to all of them. */
const LATEST = 4

type Props = { teamId: string; project: ServerProject }

export function LibraryPanel({ teamId, project }: Props) {
  const userId = useCurrentUser()?.id ?? ''
  const hasFolders = useFolderSection(teamId)
  const hasDeliverables = useDeliverablesEnabled(teamId)

  return (
    <div className="project-home-panel">
      <div className="project-home-scroll">
        <div className="project-home-stack">
          <Repositories teamId={teamId} project={project} />
          {hasDeliverables && <Deliverables teamId={teamId} userId={userId} project={project} />}
          <DriveFolderField
            teamId={teamId}
            userId={userId}
            folder={project.driveFolder ?? ''}
            editable={false}
            disabled={false}
            onChange={() => undefined}
          />
          {hasFolders && (
            <section>
              <ProjectFolders
                teamId={teamId}
                project={project}
                onSaved={() => void refreshProjects(teamId, userId)}
              />
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function Repositories({ teamId, project }: Props) {
  return (
    <section>
      <h3>{t('Repositories')}</h3>
      <p className="project-home-note">
        {project.repos.length
          ? t('The project’s Agents can open every repository that is on.')
          : t('Only for projects with code. You can link one at any time.')}
      </p>
      {project.repos.length > 0 && (
        <ul className="project-home-repos">
          {project.repos.map((repo) => (
            <li key={repo.fullName}>
              <strong>{repo.fullName}</strong>
              <span>
                {repo.useWithBots === false ? t('Linked, but not used by Bots') : repo.branch}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button size="sm" variant="secondary" onClick={() => openProjectPage(teamId, project.id)}>
          <Plus aria-hidden className="size-3.5" />
          {t('Link repository')}
        </Button>
      </div>
    </section>
  )
}

function Deliverables({ teamId, userId, project }: Props & { userId: string }) {
  const list = useQuery(
    { ...deliverablesListQuery(teamId, userId, project.id), enabled: Boolean(userId) },
    queryClient,
  )
  const latest = (list.data ?? [])
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, LATEST)

  return (
    <section>
      <h3>{t('Deliverables')}</h3>
      {list.isPending && (
        <p className="project-home-note" role="status">
          {t('Loading…')}
        </p>
      )}
      {list.isError && (
        <div role="alert">
          <p className="project-home-note">{t('Could not load the deliverables.')}</p>
          <Button size="sm" variant="ghost" onClick={() => void list.refetch()}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {list.data && latest.length === 0 && (
        <p className="project-home-note">{t('What the Agents deliver shows up here.')}</p>
      )}
      {latest.length > 0 && (
        <ul className="project-home-rows">
          {latest.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => openDeliverablesPage(teamId, project.id, item.id)}
              >
                <FileText aria-hidden className="size-4 shrink-0" />
                <span>
                  <strong>{item.title}</strong>
                  <small>{statusLabel(item.status)}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="project-home-link"
        onClick={() => openDeliverablesPage(teamId, project.id)}
      >
        {t('Open deliverables')}
      </button>
    </section>
  )
}

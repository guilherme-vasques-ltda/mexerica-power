// What a project's Agents work on: its repositories, what was delivered, the Drive folder and where it
// all sits on each computer.
import { useQuery } from '@tanstack/react-query'
import { FileText } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { DriveFolderField } from '../../projects/DriveFolderField'
import { ProjectFolders } from '../../projects/ProjectFolders'
import { refreshProjects, useProjectDriveFolderEnabled } from '../../projects/queries'
import { RepoList } from '../../projects/RepoList'
import { useFolderSection } from '../../projects/useProjectSections'
import { statusLabel } from '../deliverables/labels'
import { openDeliverablesPage } from '../deliverables/navigation'
import { deliverablesListQuery, useDeliverablesEnabled } from '../deliverables/queries'

import type { ServerProject } from '../../projects/contract'
import type { ProjectEditing } from './useProjectEdits'

/** The latest deliverables shown before the way to all of them. */
const LATEST = 4

type Props = { teamId: string; project: ServerProject; editing: ProjectEditing }

export function LibraryPanel({ teamId, project, editing }: Props) {
  const userId = useCurrentUser()?.id ?? ''
  const hasFolders = useFolderSection(teamId)
  const hasDeliverables = useDeliverablesEnabled(teamId)
  const hasDriveFolder = useProjectDriveFolderEnabled(teamId)
  const { draft, change, saving } = editing
  const folder = draft.driveFolder === undefined ? project.driveFolder : draft.driveFolder

  return (
    <div className="project-home-stack">
      <fieldset disabled={!project.canEdit || saving}>
        <RepoList
          teamId={teamId}
          editable={project.canEdit}
          repos={draft.repos}
          onChange={(repos) => change({ repos })}
        />
        {draft.repos.length === 0 && (
          <p className="project-home-note mt-1.5">
            {t('Only for projects with code. You can link one at any time.')}
          </p>
        )}
      </fieldset>
      {hasDriveFolder && (
        <DriveFolderField
          teamId={teamId}
          userId={userId}
          folder={folder ?? ''}
          editable={project.canEdit}
          disabled={saving}
          onChange={(driveFolder) => change({ driveFolder })}
        />
      )}
      {hasDeliverables && <Deliverables teamId={teamId} userId={userId} project={project} />}
      {hasFolders ? (
        <section>
          <ProjectFolders
            teamId={teamId}
            project={project}
            onSaved={() => void refreshProjects(teamId, userId)}
          />
        </section>
      ) : (
        <p className="project-home-note">
          {t('Folder on each computer: {folder}', { folder: `~/${project.folder}` })}
        </p>
      )}
    </div>
  )
}

function Deliverables({
  teamId,
  userId,
  project,
}: Pick<Props, 'teamId' | 'project'> & { userId: string }) {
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

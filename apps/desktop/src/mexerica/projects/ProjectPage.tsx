// A project's page (MEP-500), opened from Tasks or a project's row: a name, the team's GitHub
// repositories with one branch each, the instructions every task and Bot in it follows, and who
// sees it.
import { useMutation } from '@tanstack/react-query'
import { FolderGit2 } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { PageCrumbs } from '../shell/PageCrumbs'

import { createProject, removeProject, updateProject } from './client'
import { PROJECT_LIMITS, isBranchName } from './contract'
import { FormActions } from './FormActions'
import { leaveProjectPage, openProjectPage } from './project-page'
import { ProjectNotes } from './ProjectNotes'
import { ProjectSections, SectionNav } from './ProjectSections'
import {
  refreshProjects,
  useProjectManagementEnabled,
  useProjectNotesEnabled,
  useProjectsAreaEnabled,
  useServerProject,
} from './queries'
import { RepoList } from './RepoList'
import { projectSaveFailed } from './save-error'
import { useFolderSection } from './useProjectSections'
import { WhoSees } from './WhoSees'

import type { ProjectDraft, ServerProject } from './contract'
import type { ReactNode } from 'react'

const blank: ProjectDraft = {
  name: '',
  repos: [],
  instructions: '',
  visibility: 'team',
  memberIds: [],
}

/** The page Projects shows for settings/new or settings/<id>: a new project, or one to change. */
export function ProjectPage({ teamId, projectId }: { teamId: string; projectId?: string }) {
  const listed = useProjectManagementEnabled(teamId)
  const area = useProjectsAreaEnabled(teamId) || listed
  const onClose = () => leaveProjectPage(teamId, area, listed)

  const created = listed ? (id: string) => openProjectPage(teamId, id) : onClose

  if (!projectId) return <ProjectForm {...{ teamId, area, onClose }} onCreated={created} />

  return <SavedProject teamId={teamId} projectId={projectId} area={area} onClose={onClose} />
}

function SavedProject({
  teamId,
  projectId,
  area,
  onClose,
}: {
  teamId: string
  projectId: string
  area: boolean
  onClose: () => void
}) {
  const { project, loading } = useServerProject(teamId, projectId)

  if (project)
    return (
      <ProjectForm
        key={project.id}
        teamId={teamId}
        project={project}
        area={area}
        onClose={onClose}
      />
    )

  return (
    <PageFrame area={area} title={t('Project settings')} onClose={onClose}>
      <p role="status" className="text-[13px] text-secondary">
        {loading ? t('Loading…') : t('This project is no longer available.')}
      </p>
    </PageFrame>
  )
}

function PageFrame({
  area,
  title,
  onClose,
  children,
}: {
  area: boolean
  title: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
      <div className="mx-auto w-full max-w-[640px] px-6 pt-6 pb-10">
        <PageCrumbs
          home={area ? t('Projects') : t('Tasks')}
          onHome={onClose}
          trail={[{ label: title }]}
        />
        {children}
      </div>
    </div>
  )
}

function ProjectForm({
  teamId,
  project,
  area,
  onClose,
  onCreated = onClose,
}: {
  teamId: string
  project?: ServerProject
  area: boolean
  onClose: () => void
  onCreated?: (id: string) => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const perComputer = useFolderSection(teamId)
  const editable = !project || project.canEdit
  const notesEnabled = useProjectNotesEnabled(teamId)
  const [draft, setDraft] = useState<ProjectDraft>(
    project
      ? {
          name: project.name,
          repos: project.repos,
          instructions: project.instructions,
          visibility: project.visibility,
          memberIds: project.memberIds,
        }
      : blank,
  )
  const [revision] = useState(project?.revision ?? 0)
  const [removing, setRemoving] = useState(false)
  const change = (patch: Partial<ProjectDraft>) => setDraft((old) => ({ ...old, ...patch }))
  const badBranch = draft.repos.some((repo) => !isBranchName(repo.branch))

  const save = useMutation(
    {
      mutationFn: () =>
        project ? updateProject(teamId, project.id, revision, draft) : createProject(teamId, draft),
      onSuccess: async (saved) => {
        await refreshProjects(teamId, userId)
        toast.success(project ? t('Project saved') : t('Project created'))
        if (project) onClose()
        else onCreated(saved.id)
      },
      onError: projectSaveFailed,
    },
    queryClient,
  )
  const remove = useMutation(
    {
      mutationFn: () => removeProject(teamId, project?.id ?? ''),
      onSuccess: async () => {
        await refreshProjects(teamId, userId)
        onClose()
      },
      onError: (error: unknown) => toast.apiError(t('Could not delete the project'), error),
    },
    queryClient,
  )
  const busy = save.isPending || remove.isPending

  return (
    <PageFrame area={area} title={project ? project.name : t('New project')} onClose={onClose}>
      <header
        id="project-section-general"
        tabIndex={-1}
        className="mb-5 space-y-2 focus:outline-none"
      >
        <h1 className="flex items-center gap-2 text-[22px] font-semibold text-main">
          <FolderGit2 className="size-5 text-secondary" aria-hidden />
          {project ? project.name : t('New project')}
        </h1>
        <p className="text-[13px] text-secondary">
          {t(
            'Tasks and Bots in this project get its repositories, cloned on the computer they run on, and follow its instructions.',
          )}
        </p>
      </header>
      {project && <SectionNav teamId={teamId} />}
      <fieldset disabled={!editable || busy} className="space-y-4 text-[13px] text-main">
        <label className="block space-y-1">
          {t('Project name')}
          <input
            className={`${fieldClass} h-9 w-full px-3`}
            maxLength={PROJECT_LIMITS.name}
            value={draft.name}
            onChange={(event) => change({ name: event.target.value })}
          />
        </label>
        {project && (
          <p className="text-[12px] text-secondary">
            {perComputer
              ? t('Default folder: {folder}', { folder: `~/${project.folder}` })
              : t('Folder on each computer: {folder}', { folder: `~/${project.folder}` })}
          </p>
        )}
        <RepoList
          teamId={teamId}
          editable={editable}
          repos={draft.repos}
          onChange={(repos) => change({ repos })}
        />
        <label className="block">
          {t('Project instructions')}
          <textarea
            rows={5}
            maxLength={PROJECT_LIMITS.instructions}
            className={`${fieldClass} mt-1 w-full resize-y p-2.5`}
            value={draft.instructions}
            onChange={(event) => change({ instructions: event.target.value })}
            placeholder={t(
              'How to work in this project: stack, commands, rules. Each repository’s AGENTS.md still applies.',
            )}
          />
        </label>
        <WhoSees
          teamId={teamId}
          editable={editable}
          visibility={draft.visibility}
          memberIds={draft.memberIds}
          onChange={change}
        />
      </fieldset>
      <FormActions
        saved={Boolean(project)}
        editable={editable}
        busy={busy}
        canSave={Boolean(draft.name.trim())}
        onDelete={() => setRemoving(true)}
        onCancel={onClose}
        onSave={() => (badBranch ? toast.error(t('Check the branch names.')) : save.mutate())}
      />
      {project && notesEnabled && (
        <div className="mt-4 text-[13px] text-main">
          <ProjectNotes teamId={teamId} projectId={project.id} />
        </div>
      )}
      {project && <ProjectSections teamId={teamId} project={project} />}
      {removing && project && (
        <AppAlertDialog
          open
          title={t('Delete {name}?', { name: project.name })}
          description={t(
            'Its tasks and Bots stay, without the project. Clones already on computers are not deleted.',
          )}
          confirmLabel={t('Delete project')}
          destructive
          onConfirm={() => remove.mutate()}
          onClose={() => setRemoving(false)}
        />
      )}
    </PageFrame>
  )
}

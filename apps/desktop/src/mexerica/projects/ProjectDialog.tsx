// The Projects screen (MEP-500): a name, the team's GitHub repositories with one branch each, the
// instructions every task and Bot in it follows, and who sees it.
import { useMutation } from '@tanstack/react-query'
import { FolderGit2 } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { createProject, removeProject, updateProject } from './client'
import { PROJECT_LIMITS, isBranchName } from './contract'
import { refreshProjects, useProjectNotesEnabled } from './queries'
import { RepoList } from './RepoList'
import { WhoSees } from './WhoSees'
import { ProjectNotes } from './ProjectNotes'

import type { ProjectDraft, ServerProject } from './contract'

const blank: ProjectDraft = {
  name: '',
  repos: [],
  instructions: '',
  visibility: 'team',
  memberIds: [],
}

export function ProjectDialog({
  teamId,
  project,
  onClose,
}: {
  teamId: string
  project?: ServerProject
  onClose: () => void
}) {
  const userId = useCurrentUser()?.id ?? ''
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
  const [removing, setRemoving] = useState(false)
  const change = (patch: Partial<ProjectDraft>) => setDraft((old) => ({ ...old, ...patch }))
  const badBranch = draft.repos.some((repo) => !isBranchName(repo.branch))

  const save = useMutation(
    {
      mutationFn: () =>
        project
          ? updateProject(teamId, project.id, project.revision, draft)
          : createProject(teamId, draft),
      onSuccess: async () => {
        await refreshProjects(teamId, userId)
        toast.success(project ? t('Project saved') : t('Project created'))
        onClose()
      },
      onError: (error: unknown) => toast.apiError(t('Could not save the project'), error),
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
    <Modal
      open
      onClose={busy ? undefined : onClose}
      width={560}
      title={project ? project.name : t('New project')}
      description={t(
        'Tasks and Bots in this project get its repositories, cloned on the computer they run on, and follow its instructions.',
      )}
      headerLeading={<FolderGit2 className="size-4 text-secondary" />}
      closeOnBackdrop={false}
      footer={
        <div className="flex items-center gap-2 px-5 py-4">
          {project && editable && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemoving(true)}>
              {t('Delete project')}
            </Button>
          )}
          <div className="flex-1" />
          <Button size="sm" variant="secondary" disabled={busy} onClick={onClose}>
            {editable ? t('Cancel') : t('Close')}
          </Button>
          {editable && (
            <Button
              size="sm"
              disabled={busy || !draft.name.trim()}
              onClick={() =>
                badBranch ? toast.error(t('Check the branch names.')) : save.mutate()
              }
            >
              {project ? t('Save') : t('Create project')}
            </Button>
          )}
        </div>
      }
    >
      <fieldset
        disabled={!editable || busy}
        className="space-y-4 px-5 pt-2 pb-3 text-[13px] text-main"
      >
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
            {t('Folder on each computer: {folder}', { folder: `~/${project.folder}` })}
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
      {project && notesEnabled && (
        <div className="px-5 pb-3 text-[13px] text-main">
          <ProjectNotes teamId={teamId} projectId={project.id} />
        </div>
      )}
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
    </Modal>
  )
}

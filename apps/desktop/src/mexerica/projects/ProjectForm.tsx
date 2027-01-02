// The form of a project's page (MEP-500): a new project, or one to change, with its start-from-scratch
// choice on this computer (MEP-1383).
import { useMutation } from '@tanstack/react-query'
import { Folder, FolderGit2 } from 'lucide-react'
import { useRef, useState } from 'react'

import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { DeliverablesEntry } from '../projects-area/deliverables/DeliverablesEntry'
import { WorkflowsEntry } from '../projects-area/workflows/WorkflowsEntry'

import { CategoryField } from './CategoryField'
import { parseCategory } from './category-contract'
import { PROJECT_LIMITS } from './contract'
import { makesFolder } from './drive-folder-words'
import { DriveFolderField, DriveFolderStays } from './DriveFolderField'
import { FormActions } from './FormActions'
import { createFromForm } from './new/createFromForm'
import { NewProjectFields } from './new/NewProjectFields'
import { ProjectPageFrame } from './PageFrame'
import { ProjectNotes } from './ProjectNotes'
import { ProjectSections, SectionNav } from './ProjectSections'
import {
  refreshProjects,
  useProjectCategoriesEnabled,
  useProjectDriveFolderEnabled,
  useProjectNotesEnabled,
} from './queries'
import { RepoList } from './RepoList'
import { draftOf, draftProblem, saveProject, withNewRepos } from './save'
import { projectSaveFailed } from './save-error'
import { startErrorText } from './start/errorText'
import { useStartChoice } from './start/useStartChoice'
import { useDriveFolderMaker } from './useDriveFolderMaker'
import { useFolderSection } from './useProjectSections'
import { useConfirmNewPeople } from './useConfirmNewPeople'
import { useRemoveProject } from './useRemoveProject'
import { WhoSees } from './WhoSees'

import type { ProjectDraft, ServerProject } from './contract'
import type { CreateOutcome } from './new/createFromForm'
import type { ProjectKind } from './new/KindCards'
import type { NoteInProgress } from './ProjectNotes'

export function ProjectForm({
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
  const categoriesEnabled = useProjectCategoriesEnabled(teamId)
  const driveFolderEnabled = useProjectDriveFolderEnabled(teamId)
  const folders = useDriveFolderMaker(teamId)
  const [draft, setDraft] = useState<ProjectDraft>(() =>
    project ? draftOf(project) : { ...draftOf(), visibility: 'private' },
  )
  const [kind, setKind] = useState<ProjectKind>('simple')
  const [revision, setRevision] = useState(project?.revision ?? 0)
  const [justSaved, setJustSaved] = useState(false)
  const notes = useRef<NoteInProgress>(null)
  const { start, changeStart, changeName, ready: startReady } = useStartChoice(teamId)
  const change = (patch: Partial<ProjectDraft>) => {
    setDraft((old) => ({ ...old, ...patch }))
    setJustSaved(false)
    if (typeof patch.name === 'string') changeName(patch.name)
  }
  /**
   * A section below saved the project. A write over the revision this form holds left every other
   * field as the form read it, so only the new repository joins the draft; a write over a newer one
   * carries someone else's change, and the form keeps its revision for the server to refuse.
   */
  const savedBelow = (saved: ServerProject) => {
    if (saved.revision !== revision + 1) return
    setRevision(saved.revision)
    setDraft((old) => ({
      ...old,
      repos: withNewRepos(old.repos, project?.repos ?? [], saved.repos),
    }))
  }
  const code = Boolean(project) || kind === 'code'
  const category = draft.category === undefined ? project?.category : draft.category
  const validCategory = !categoriesEnabled || category == null || Boolean(parseCategory(category))

  const save = useMutation(
    {
      mutationFn: async (): Promise<CreateOutcome> => {
        const { category, driveFolder, ...fields } = draft
        const input = {
          ...fields,
          ...(categoriesEnabled && category !== undefined ? { category } : {}),
          ...(driveFolderEnabled && driveFolder !== undefined ? { driveFolder } : {}),
        }

        if (project) return { saved: await saveProject(teamId, project.id, revision, input) }

        return await createFromForm(
          teamId,
          input,
          kind,
          start,
          folders.offered && makesFolder(draft),
        )
      },
      onSuccess: async (outcome) => {
        // The page may stay open: the form goes on from this save.
        setRevision(outcome.saved.revision)
        await refreshProjects(teamId, userId)
        const note = notes.current

        if (outcome.start?.error) toast.error(startErrorText(outcome.start.error.kind))
        else if (outcome.startError)
          toast.error(
            t('The project was created, but its folder could not be prepared on this computer.'),
          )
        else toast.success(project ? t('Project saved') : t('Project created'), note?.unsaved)
        if (outcome.folderFailed) folders.failedWith(outcome.saved.id)
        if (!project) onCreated(outcome.saved.id)
        else if (note?.unsaved) {
          setJustSaved(true)
          note.focus()
        } else onClose()
      },
      onError: projectSaveFailed,
    },
    queryClient,
  )
  const removal = useRemoveProject(teamId, project, onClose)
  const people = useConfirmNewPeople(teamId, project, draft)
  const busy = save.isPending || removal.pending

  return (
    <ProjectPageFrame
      area={area}
      trail={[{ label: project ? project.name : t('New project') }]}
      onClose={onClose}
    >
      <header
        id="project-section-general"
        tabIndex={-1}
        className="mb-5 space-y-2 focus:outline-none"
      >
        <h1 className="flex items-center gap-2 text-[22px] font-semibold text-main">
          {project ? (
            <FolderGit2 className="size-5 text-secondary" aria-hidden />
          ) : (
            <Folder className="size-5 text-secondary" aria-hidden />
          )}
          {project ? project.name : t('New project')}
        </h1>
        {project && (
          <p className="text-[13px] text-secondary">
            {t(
              'Tasks and Bots in this project get its repositories, cloned on the computer they run on, and follow its instructions.',
            )}
          </p>
        )}
      </header>
      {project && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <DeliverablesEntry teamId={teamId} projectId={project.id} />
          <WorkflowsEntry teamId={teamId} projectId={project.id} />
        </div>
      )}
      {project && <SectionNav teamId={teamId} />}
      {project ? (
        <>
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
            {categoriesEnabled && (
              <CategoryField
                category={category}
                disabled={!editable || busy}
                onChange={(category) => change({ category })}
              />
            )}
            <p className="text-[12px] text-secondary">
              {perComputer
                ? t('Default folder: {folder}', { folder: `~/${project.folder}` })
                : t('Folder on each computer: {folder}', { folder: `~/${project.folder}` })}
            </p>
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
            <DriveFolderStays project={project} draft={draft} />
          </fieldset>
          {driveFolderEnabled && (
            <DriveFolderField
              teamId={teamId}
              userId={userId}
              project={project}
              draft={draft}
              disabled={busy}
              onChange={(driveFolder) => change({ driveFolder })}
              onMade={savedBelow}
            />
          )}
        </>
      ) : (
        <NewProjectFields
          teamId={teamId}
          userId={userId}
          kind={kind}
          onKind={setKind}
          draft={draft}
          onChange={change}
          start={start}
          onStart={changeStart}
          makesFolders={folders.offered}
          busy={busy}
        />
      )}
      <FormActions
        saved={Boolean(project)}
        editable={editable}
        busy={busy}
        justSaved={justSaved}
        canSave={Boolean(draft.name.trim()) && (!code || startReady) && validCategory}
        onDelete={removal.ask}
        onCancel={onClose}
        onSave={() => {
          const problem = code && draftProblem(draft)

          if (problem) toast.error(problem)
          else people.confirm(() => save.mutate())
        }}
      />
      {project && notesEnabled && (
        <div
          id="project-section-wiki"
          tabIndex={-1}
          className="mt-4 text-[13px] text-main focus:outline-none"
        >
          <ProjectNotes ref={notes} teamId={teamId} projectId={project.id} />
        </div>
      )}
      {project && <ProjectSections teamId={teamId} project={project} onSaved={savedBelow} />}
      {removal.dialog}
      {people.dialog}
    </ProjectPageFrame>
  )
}

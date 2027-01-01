import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { parseCategory } from '../../projects/category-contract'
import { refreshProjects } from '../../projects/queries'
import { draftProblem, holdsDraft, saveProject } from '../../projects/save'
import { projectSaveFailed } from '../../projects/save-error'

import { draftWith, revisionOf } from './edits'

import type { ProjectDraft, ServerProject } from '../../projects/contract'
import type { ProjectEdits } from './edits'

/** One unsaved draft for every page of a project's settings, saved together. */
export function useProjectEdits(teamId: string, project: ServerProject) {
  const userId = useCurrentUser()?.id ?? ''
  const [edits, setEdits] = useState<ProjectEdits>()
  const draft = draftWith(project, edits)
  const save = useMutation(
    {
      mutationFn: () => saveProject(teamId, project.id, revisionOf(project, edits), draft),
      onSuccess: async () => {
        await refreshProjects(teamId, userId)
        setEdits(undefined)
        toast.success(t('Project saved'))
      },
      onError: (error: unknown) => {
        projectSaveFailed(error)
        void refreshProjects(teamId, userId)
      },
    },
    queryClient,
  )

  return {
    draft,
    valid:
      Boolean(draft.name.trim()) &&
      (draft.category == null || Boolean(parseCategory(draft.category))),
    dirty: edits !== undefined && !holdsDraft(project, draft),
    saving: save.isPending,
    change: (patch: Partial<ProjectDraft>) =>
      setEdits((old) => ({ from: old?.from ?? project, patch: { ...old?.patch, ...patch } })),
    discard: () => setEdits(undefined),
    save: () => {
      const problem = draftProblem(draft)

      if (problem) toast.error(problem)
      else save.mutate()
    },
  }
}

export type ProjectEditing = ReturnType<typeof useProjectEdits>

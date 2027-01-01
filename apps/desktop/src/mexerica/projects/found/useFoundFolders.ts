// The folders the app found for a person's own project as they open its conversation (MEP-2944). What it
// linked stays said until the app closes.
import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { hasComputer } from '../../computer/here'
import { useProjectCloneEnabled } from '../clone/projectClonePref'
import { chooseFound, declineFound, findFolders, unlinkRepository } from '../folders-client'
import { projectKeys, useProjectFoldersEnabled } from '../queries'

import type { FoundFolders } from '../../../../shared/mexerica/project-found'
import type { ServerProject } from '../contract'

type Linked = FoundFolders['linked'][number] & { undone?: true }
type Said = { linked: Linked[]; choices: FoundFolders['choices'] }

const NOTHING: Said = { linked: [], choices: [] }

const say = (said: Said, line: Linked): Said => ({
  linked: [...said.linked.filter((item) => item.fullName !== line.fullName), line],
  choices: said.choices.filter((item) => item.fullName !== line.fullName),
})

export function useFoundFolders(teamId: string, project: ServerProject) {
  const userId = useCurrentUser()?.id ?? ''
  const { id } = project
  const folders = [...projectKeys.all(teamId, userId), 'folders', id] as const
  const key = [...projectKeys.all(teamId, userId), 'found', id] as const
  const known = useProjectFoldersEnabled(teamId)
  const gitOn = useProjectCloneEnabled()
  const said = useQuery(
    {
      queryKey: key,
      queryFn: async (): Promise<Said> => {
        const found = await findFolders(teamId, id)
        const before = queryClient.getQueryData<Said>(key) ?? NOTHING

        if (found.linked.length > 0) await queryClient.invalidateQueries({ queryKey: folders })

        return found.linked.reduce<Said>(say, { ...before, choices: found.choices })
      },
      enabled:
        Boolean(teamId && userId) &&
        known &&
        gitOn &&
        hasComputer() &&
        project.visibility === 'private' &&
        project.createdBy === userId &&
        project.repos.length > 0,
      staleTime: 0,
      gcTime: Infinity,
      retry: false,
      refetchOnWindowFocus: false,
    },
    queryClient,
  )
  const put = async (change: (before: Said) => Said) => {
    queryClient.setQueryData<Said>(key, (before) => change(before ?? NOTHING))
    await queryClient.invalidateQueries({ queryKey: folders })
  }
  const onError = (error: unknown) => {
    toast.apiError(t('Could not change the folder'), error)
  }
  const undo = useMutation(
    {
      mutationFn: (line: Linked) => unlinkRepository(teamId, id, line.fullName),
      onSuccess: (_, line) => put((before) => say(before, { ...line, undone: true })),
      onError,
    },
    queryClient,
  )
  const choose = useMutation(
    {
      mutationFn: ({ fullName, path }: { fullName: string; path: string }) =>
        chooseFound(teamId, id, fullName, path),
      onSuccess: async (linked, choice) => {
        if (linked) return put((before) => say(before, choice))
        toast.error(t('The folder is no longer there. Locate it again.'))
        await said.refetch()
      },
      onError,
    },
    queryClient,
  )
  const decline = useMutation(
    {
      mutationFn: (fullName: string) => declineFound(teamId, id, fullName),
      onSuccess: (_, fullName) =>
        put((before) => ({
          ...before,
          choices: before.choices.filter((item) => item.fullName !== fullName),
        })),
      onError,
    },
    queryClient,
  )

  return {
    ...(said.data ?? NOTHING),
    busy: undo.isPending || choose.isPending || decline.isPending,
    undo: undo.mutate,
    choose: choose.mutate,
    decline: decline.mutate,
  }
}

export type FoundControl = ReturnType<typeof useFoundFolders>

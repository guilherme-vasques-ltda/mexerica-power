import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { LoadFailed } from '../../views/settings/shared'

import { OtherComputerCard, ThisComputerCard } from './clone/FolderCards'
import { setProjectCloneEnabled, useProjectCloneEnabled } from './clone/projectClonePref'
import {
  cancelRepositoryClone,
  chooseProjectFolder,
  cloneRepository,
  forgetComputer,
  loadClones,
  loadComputers,
  loadLocalRepos,
  loadThisComputer,
  useDefaultFolder as defaultProjectFolder,
} from './folders-client'
import { projectKeys } from './queries'
import { useRepoLink } from './clone/useRepoLink'
import { PublishFolderDialog } from './start/PublishFolderDialog'

import type { RepoCloneState } from '../../../shared/mexerica/project-clone'
import type { CloneControl } from './clone/RepoStates'
import type { ProjectSectionProps } from './project-sections'

const CLONE_POLL_MS = 2000

/** The Folders section of a project: this computer and the person's others. */
export function ProjectFolders({ teamId, project, onSaved }: ProjectSectionProps) {
  const userId = useCurrentUser()?.id ?? ''
  const base = [...projectKeys.all(teamId, userId), 'folders', project.id] as const
  const thisKey = [...base, 'this'] as const
  const computersKey = [...base, 'computers'] as const
  const clonesKey = [...base, 'clones'] as const
  const localReposKey = [...base, 'local-repos'] as const
  const ready = Boolean(teamId && userId)
  const cloneEnabled = useProjectCloneEnabled()
  const [publishing, setPublishing] = useState<string | null>(null)

  const mine = useQuery(
    {
      queryKey: thisKey,
      queryFn: () => loadThisComputer(teamId, project),
      enabled: ready,
    },
    queryClient,
  )
  const computers = useQuery(
    {
      queryKey: computersKey,
      queryFn: () => loadComputers(teamId, project.id),
      enabled: ready,
    },
    queryClient,
  )
  const thisComputer = mine.data
  const localRepos = useQuery(
    {
      queryKey: localReposKey,
      queryFn: () => loadLocalRepos(teamId, project),
      enabled: ready && cloneEnabled && thisComputer?.folder !== 'moved',
    },
    queryClient,
  )
  const clones = useQuery(
    {
      queryKey: clonesKey,
      queryFn: () => loadClones(teamId, project.id),
      enabled: ready && cloneEnabled && thisComputer?.folder !== 'moved',
      refetchInterval: (query) =>
        query.state.data?.some((item) => item.state === 'cloning') ? CLONE_POLL_MS : false,
    },
    queryClient,
  )

  const choose = useMutation(
    {
      mutationFn: () => chooseProjectFolder(teamId, project),
      onSuccess: async (next) => {
        queryClient.setQueryData(thisKey, next)
        await queryClient.invalidateQueries({ queryKey: computersKey })
      },
      onError: (error: unknown) => toast.apiError(t('Could not change the folder'), error),
    },
    queryClient,
  )
  const defaultFolder = useMutation(
    {
      mutationFn: () => defaultProjectFolder(teamId, project),
      onSuccess: async (next) => {
        queryClient.setQueryData(thisKey, next)
        await queryClient.invalidateQueries({ queryKey: computersKey })
      },
      onError: (error: unknown) => toast.apiError(t('Could not change the folder'), error),
    },
    queryClient,
  )
  const forget = useMutation(
    {
      mutationFn: (device: string) => forgetComputer(teamId, project.id, device),
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: computersKey })
      },
      onError: (error: unknown) => toast.apiError(t('Could not forget the computer'), error),
    },
    queryClient,
  )
  const startClone = useMutation(
    {
      mutationFn: (fullName: string) => cloneRepository(teamId, project.id, fullName),
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: clonesKey })
      },
      onError: () => toast.error(t("Couldn't clone this repository. Try again.")),
    },
    queryClient,
  )
  const stopClone = useMutation(
    {
      mutationFn: (fullName: string) => cancelRepositoryClone(teamId, project.id, fullName),
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: clonesKey })
      },
      onError: () => toast.error(t("Couldn't stop the clone. Try again.")),
    },
    queryClient,
  )
  const refetchedClones = useRef<Map<string, RepoCloneState['state']> | undefined>(undefined)

  useEffect(() => {
    const data = clones.data

    if (!data) return
    const before = refetchedClones.current
    const settled = data.some((item) => {
      const previous = before?.get(item.fullName)

      return (
        (previous === 'cloning' && item.state !== 'cloning') ||
        (before === undefined && item.state === 'ready')
      )
    })

    refetchedClones.current = new Map(data.map((item) => [item.fullName, item.state]))
    if (settled)
      void queryClient.invalidateQueries({
        queryKey: [...projectKeys.all(teamId, userId), 'folders', project.id, 'this'],
      })
  }, [clones.data, teamId, userId, project.id])

  const link = useRepoLink(teamId, project.id, async (next) => {
    queryClient.setQueryData(thisKey, next)
    await queryClient.invalidateQueries({ queryKey: computersKey })
  })
  const busy = choose.isPending || defaultFolder.isPending || forget.isPending || link.busy
  const others = thisComputer
    ? (computers.data ?? []).filter((computer) => computer.device !== thisComputer.device)
    : []
  const clone: CloneControl | undefined = cloneEnabled
    ? {
        states: clones.data ?? [],
        busy: startClone.isPending || stopClone.isPending,
        onClone: (fullName) => startClone.mutate(fullName),
        onCancel: (fullName) => stopClone.mutate(fullName),
      }
    : undefined

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-[15px] font-semibold">{t('Folders')}</h2>
        <p className="text-[12px] text-secondary">
          {t(
            'Where this project lives on each of your computers. Each computer can use its own folder.',
          )}
        </p>
        {project.visibility === 'private' && project.repos.length > 0 && cloneEnabled && (
          <p className="text-[12px] text-secondary">
            {t(
              'When Mexerica finds the folder of a repository of this project, it links it and says so in the conversation, with Undo.',
            )}
          </p>
        )}
      </div>
      {mine.isPending && (
        <p role="status" className="text-[12px] text-secondary">
          {t('Loading…')}
        </p>
      )}
      {mine.isError && (
        <LoadFailed
          message={t('Could not read the folders on this computer.')}
          onRetry={() => void mine.refetch()}
        />
      )}
      {thisComputer && (
        <ThisComputerCard
          teamId={teamId}
          project={project}
          computer={thisComputer}
          busy={busy}
          cloneEnabled={cloneEnabled}
          onToggleClone={setProjectCloneEnabled}
          onChoose={() => choose.mutate()}
          onDefault={() => defaultFolder.mutate()}
          clone={clone}
          link={cloneEnabled ? link : undefined}
          onSaved={onSaved}
          onCloneStarted={() => void queryClient.invalidateQueries({ queryKey: clonesKey })}
          localRepos={cloneEnabled ? (localRepos.data ?? []) : []}
          onPublish={setPublishing}
        />
      )}
      {publishing && (
        <PublishFolderDialog
          key={publishing}
          teamId={teamId}
          userId={userId}
          project={project}
          folderName={publishing}
          onClose={() => setPublishing(null)}
          onSaved={onSaved}
          onPublished={async () => {
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: localReposKey }),
              queryClient.invalidateQueries({ queryKey: thisKey }),
              queryClient.invalidateQueries({ queryKey: computersKey }),
            ])
          }}
        />
      )}
      {others.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-[13px] font-semibold text-main">{t('Your other computers')}</h3>
          {others.map((computer) => (
            <OtherComputerCard
              key={computer.device}
              computer={computer}
              busy={busy}
              onForget={() => forget.mutate(computer.device)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

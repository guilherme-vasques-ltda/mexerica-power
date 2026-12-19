import { useMutation, useQuery } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'

import { chatTime } from '../../components/sidebar/chat-preview'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { LoadFailed } from '../../views/settings/shared'

import {
  chooseProjectFolder,
  forgetComputer,
  loadComputers,
  loadThisComputer,
  useDefaultFolder as defaultProjectFolder,
} from './folders-client'
import { projectKeys } from './queries'

import type {
  ComputerFolders,
  RepoFolder,
  ThisComputer,
} from '../../../shared/mexerica/project-folders'
import type { ProjectSectionProps } from './project-sections'

function RepoStates({ repos, here }: { repos: RepoFolder[]; here: boolean }) {
  if (repos.length === 0) return null

  return (
    <ul className="space-y-1">
      {repos.map((repo) => (
        <li key={repo.fullName} className="flex items-center gap-2 text-[12px]">
          <span className="min-w-0 flex-1 truncate text-secondary">{repo.fullName}</span>
          {repo.state === 'ready' ? (
            <span className="shrink-0 text-secondary">{t('Ready')}</span>
          ) : (
            <span
              className="shrink-0 text-tertiary"
              title={t('A task clones it the first time it needs it.')}
            >
              {here ? t('Not cloned here yet') : t('Not cloned there yet')}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

function ThisComputerCard({
  computer,
  busy,
  onChoose,
  onDefault,
}: {
  computer: ThisComputer
  busy: boolean
  onChoose: () => void
  onDefault: () => void
}) {
  const moved = computer.folder === 'moved'

  return (
    <div className="space-y-2 rounded-lg border border-line-control bg-surface-sunken p-3">
      <p className="text-[13px] font-medium text-main">
        {computer.label} · {t('this computer')}
      </p>
      {moved ? (
        <p role="alert" className="text-[12px] text-status-warning">
          {t('The folder moved. Choose it again.')}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {computer.path && (
            <p className="min-w-0 flex-1 truncate text-[12px] text-secondary" title={computer.path}>
              {computer.path}
            </p>
          )}
          <span className="shrink-0 rounded border border-line-control px-1.5 text-[11px] text-secondary">
            {computer.folder === 'default' ? t('Default folder') : t('Chosen folder')}
          </span>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={onChoose}>
          {moved ? t('Choose again') : t('Choose folder…')}
        </Button>
        {computer.folder !== 'default' && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={onDefault}>
            {t('Use the default folder')}
          </Button>
        )}
      </div>
      <RepoStates repos={computer.repos} here />
    </div>
  )
}

function OtherComputerCard({
  computer,
  busy,
  onForget,
}: {
  computer: ComputerFolders
  busy: boolean
  onForget: () => void
}) {
  return (
    <div className="space-y-2 rounded-lg border border-line-control bg-surface-sunken p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-main">{computer.label}</p>
          <p className="text-[12px] text-secondary">
            {t('Updated {when}', { when: chatTime(computer.updatedAt) ?? '' })}
          </p>
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('Forget {name}', { name: computer.label })}
          disabled={busy}
          onClick={onForget}
        >
          <Trash2 className="size-3.5" aria-hidden />
        </Button>
      </div>
      {computer.folder === 'moved' && (
        <p className="text-[12px] text-status-warning">
          {t('The folder moved there. Fix it on that computer.')}
        </p>
      )}
      <RepoStates repos={computer.repos} here={false} />
    </div>
  )
}

/** The Folders section of a project: this computer and the person's others. */
export function ProjectFolders({ teamId, project }: ProjectSectionProps) {
  const userId = useCurrentUser()?.id ?? ''
  const base = [...projectKeys.all(teamId, userId), 'folders', project.id] as const
  const thisKey = [...base, 'this'] as const
  const computersKey = [...base, 'computers'] as const
  const ready = Boolean(teamId && userId)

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
  const busy = choose.isPending || defaultFolder.isPending || forget.isPending
  const thisComputer = mine.data
  const others = thisComputer
    ? (computers.data ?? []).filter((computer) => computer.device !== thisComputer.device)
    : []

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-[15px] font-semibold">{t('Folders')}</h2>
        <p className="text-[12px] text-secondary">
          {t(
            'Where this project lives on each of your computers. Each computer can use its own folder.',
          )}
        </p>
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
          computer={thisComputer}
          busy={busy}
          onChoose={() => choose.mutate()}
          onDefault={() => defaultFolder.mutate()}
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

import { useMutation, useQuery } from '@tanstack/react-query'

import { toast, toastManager } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { NO_STORAGE } from './contract'
import { folderLabel } from './labels'
import { deviceOff, toastDeviceOff } from './use-storage-place'

import type { BotStorageOp, StorageCapabilities } from './contract'
import type { StoragePlaceOp } from './places'

const CAPABILITIES_MS = 5 * 60 * 1000

const filesKey = (teamId: string, bot: string) =>
  [...queryKeys.team(teamId), 'mexerica-files', bot] as const

/** What the server announces for bot files; everything off until it says botStorage. */
export function useStorageCapabilities(): StorageCapabilities {
  const user = useCurrentUser()
  const query = useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-storage-capabilities'] as const,
      queryFn: () => window.api.mexericaStorageCapabilities(),
      staleTime: CAPABILITIES_MS,
      refetchInterval: CAPABILITIES_MS,
      retry: false,
      enabled: Boolean(user?.id),
    },
    queryClient,
  )

  return query.data ?? NO_STORAGE
}

export function useStorageQuota(enabled: boolean) {
  return useStorageQuotaQuery(enabled).data
}

export function useStorageQuotaQuery(enabled: boolean) {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-storage-quota'] as const,
      queryFn: () => window.api.mexericaStorageQuota(),
      enabled: enabled && Boolean(user?.id),
    },
    queryClient,
  )
}

function useBotRead<Op extends BotStorageOp>(
  teamId: string,
  bot: string,
  op: Op,
  enabled: boolean,
  refetchInterval?: number,
) {
  return useQuery(
    {
      queryKey: [...filesKey(teamId, bot), op] as const,
      queryFn: () => window.api.mexericaBotStorage(teamId, bot, op),
      enabled,
      refetchInterval,
    },
    queryClient,
  )
}

export function useBotUsage(teamId: string, bot: string, enabled: boolean) {
  return useBotRead(teamId, bot, { kind: 'usage' }, enabled).data
}

export function useBotDeletions(teamId: string, bot: string, enabled: boolean) {
  return useBotRead(teamId, bot, { kind: 'deletions' }, enabled, 60_000).data ?? []
}

export function useBotListing(teamId: string, bot: string, folder: string | null, enabled = true) {
  return useBotRead(
    teamId,
    bot,
    folder === null ? { kind: 'trashList' } : { kind: 'list', folder },
    enabled,
  )
}

/** Every change refreshes the bot's lists, its usage and the person's quota. */
export function useBotFilesChange(teamId: string, bot: string) {
  return useMutation(
    {
      mutationFn: (op: BotStorageOp) => window.api.mexericaBotStorage(teamId, bot, op),
      onError: (err) =>
        deviceOff(err) ? toastDeviceOff() : toast.apiError(t('Could not change the file'), err),
      onSettled: () =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: filesKey(teamId, bot) }),
          queryClient.invalidateQueries({
            predicate: ({ queryKey }) => queryKey[2] === 'mexerica-storage-quota',
          }),
        ]),
    },
    queryClient,
  )
}

export function downloadBotFile(teamId: string, bot: string, fileId: string, name: string) {
  window.api
    .mexericaBotStorageDownload(teamId, bot, fileId, name)
    .then((saved) => {
      if (saved) toast.success(t('File saved'))
    })
    .catch((err: unknown) =>
      deviceOff(err) ? toastDeviceOff() : toast.apiError(t('Could not download the file'), err),
    )
}

/** A copy of the Bot, or of its conversations, saved into its own space; its lists refresh. */
export function useSaveCopy(teamId: string, bot: string) {
  return useMutation(
    {
      mutationFn: (kind: Extract<StoragePlaceOp['kind'], 'backup' | 'exportConversations'>) =>
        window.api.mexericaStoragePlace(teamId, { kind, bot }),
      onError: (err) =>
        deviceOff(err) ? toastDeviceOff() : toast.apiError(t('Could not save the copy'), err),
      onSettled: () => queryClient.invalidateQueries({ queryKey: filesKey(teamId, bot) }),
    },
    queryClient,
  )
}

/** Saves the selected conversation with the same access and destination as the Bot's files. */
export function useExportConversation(teamId: string, bot: string, conversationId: string) {
  return useMutation(
    {
      mutationFn: async () => {
        const copy = await window.api.mexericaStoragePlace(teamId, {
          kind: 'exportConversations',
          bot,
          conversationId,
        })

        if (!copy) throw new Error('Missing conversation copy receipt')

        return copy
      },
      onMutate: () => toast.info(t('Saving the copy…'), undefined, { timeoutMs: 0, dedupe: false }),
      onSuccess: ({ file, left, leftMessages }) => {
        const where = t('Saved “{name}” in {folder}.', {
          name: file.name,
          folder: `${t('Files')} / ${folderLabel(file.folder)}`,
        })
        const action = {
          label: t('Download file'),
          onClick: () => downloadBotFile(teamId, bot, file.id, file.name),
        }

        if (left > 0) {
          const omissions =
            leftMessages === undefined
              ? t('Some items did not fit and were left out.')
              : t('Messages left out ({count})', { count: leftMessages.toLocaleString(locale) })

          toast.info(t('Partial conversation copy'), `${where} ${omissions}`, { action })
        } else {
          toast.success(t('File saved'), where, { action })
        }
      },
      onError: (err) =>
        deviceOff(err)
          ? toastDeviceOff()
          : toast.apiError(t('Could not save the copy'), err, {
              fallback: t('Check your connection and try again.'),
            }),
      onSettled: (_data, _error, _input, notice) => {
        if (notice) toastManager.close(notice)

        return Promise.all([
          queryClient.invalidateQueries({ queryKey: filesKey(teamId, bot) }),
          queryClient.invalidateQueries({
            predicate: ({ queryKey }) => queryKey[2] === 'mexerica-storage-quota',
          }),
        ])
      },
    },
    queryClient,
  )
}

/** "Upload file": the picker, then the file into the open folder; the lists and quota refresh. */
export function useBotUpload(teamId: string, bot: string) {
  return useMutation(
    {
      mutationFn: (folder: string) => window.api.mexericaBotStorageUpload(teamId, bot, folder),
      onSuccess: (name) => {
        if (name) toast.success(t('“{name}” was uploaded', { name }))
      },
      onError: (err) =>
        deviceOff(err) ? toastDeviceOff() : toast.apiError(t('Could not upload the file'), err),
      onSettled: () =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: filesKey(teamId, bot) }),
          queryClient.invalidateQueries({
            predicate: ({ queryKey }) => queryKey[2] === 'mexerica-storage-quota',
          }),
        ]),
    },
    queryClient,
  )
}

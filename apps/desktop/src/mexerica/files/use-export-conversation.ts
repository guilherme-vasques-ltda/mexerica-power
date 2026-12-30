import { useMutation } from '@tanstack/react-query'

import { toast, toastManager } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { folderLabel } from './labels'
import { downloadBotFile, refreshBotFiles } from './use-bot-files'
import { deviceOff, toastDeviceOff } from './use-storage-place'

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

        return refreshBotFiles(teamId, bot)
      },
    },
    queryClient,
  )
}

import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { uploadDriveFile } from './client'
import { MAX_DRIVE_UPLOAD } from './contract'

import type { DriveTarget } from './contract'
import type { DragEvent } from 'react'

type Place = { teamId: string; userId: string; target: DriveTarget | null; folder: string }

/** Sends files into the open folder, one after the other, from the button or from a drop. */
export function useDriveUpload({ teamId, userId, target, folder }: Place) {
  const upload = useMutation(
    {
      mutationFn: async ({ to, path, files }: { to: DriveTarget; path: string; files: File[] }) => {
        for (const file of files) await uploadDriveFile(teamId, to, path, file)
      },
      onSuccess: (_, { files }) =>
        toast.success(
          files.length === 1
            ? t('File uploaded')
            : t('{count} files uploaded', { count: files.length }),
        ),
      onError: (error) => toast.apiError(t('Could not upload the file'), error),
      onSettled: (_, __, { to, path }) => {
        if (to.scope === 'bot')
          void queryClient.invalidateQueries({
            queryKey: [...queryKeys.team(teamId), 'mexerica-files', to.ref],
          })
        void queryClient.invalidateQueries({
          queryKey: [...queryKeys.team(teamId), 'drive', userId, 'files', to, path],
        })
      },
    },
    queryClient,
  )

  return {
    uploading: upload.isPending,
    send: (files: File[]) => {
      if (!target || !files.length || upload.isPending) return
      if (files.some((file) => file.size > MAX_DRIVE_UPLOAD)) {
        toast.error(t('Choose a file up to 100 MiB.'))

        return
      }
      upload.mutate({ to: target, path: folder, files })
    },
  }
}

export type DriveUpload = ReturnType<typeof useDriveUpload>

/** Props of the area that takes files dragged from the computer, and whether some are over it. */
export function useFileDrop(enabled: boolean, send: (files: File[]) => void) {
  const [over, setOver] = useState(false)

  if (!enabled) return { over: false, zone: {} }
  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

  return {
    over,
    zone: {
      onDragOver(event: DragEvent) {
        if (!carriesFiles(event)) return
        event.preventDefault()
        setOver(true)
      },
      onDragLeave(event: DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
      },
      onDrop(event: DragEvent) {
        if (!carriesFiles(event)) return
        event.preventDefault()
        setOver(false)
        const folder = [...event.dataTransfer.items].some(
          (item) => item.webkitGetAsEntry()?.isDirectory,
        )

        if (folder) toast.error(t('Folders cannot be dropped here. Drop the files inside them.'))
        else send([...event.dataTransfer.files])
      },
    },
  }
}

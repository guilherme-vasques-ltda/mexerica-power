// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation } from '@tanstack/react-query'
import { FileUp, Plus, Upload } from 'lucide-react'
import { useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { BotFilesView } from '../files/BotFiles'
import { useStorageCapabilities } from '../files/use-bot-files'

import { uploadDriveFile } from './client'
import { MAX_DRIVE_UPLOAD } from './contract'
import { importText } from './library'

import type { DriveTarget } from './contract'
import type { Source } from './CreateDocument'

type Props = {
  userId: string
  teamId: string
  target: DriveTarget | null
  folder: string
  canUpload: boolean
  bot?: string
  onRefresh: () => void
  onCreate: (source: Source) => void
}

function BotManager({
  teamId,
  bot,
  onRefresh,
}: {
  teamId: string
  bot: string
  onRefresh: () => void
}) {
  const [open, setOpen] = useState(false)
  const capabilities = useStorageCapabilities()

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        {t('Manage Bot files')}
      </Button>
      <Modal
        open={open}
        title={t('Files')}
        width={640}
        fillHeight
        onClose={() => {
          setOpen(false)
          onRefresh()
        }}
      >
        {open && <BotFilesView teamId={teamId} bot={bot} quota={capabilities.quota} />}
      </Modal>
    </>
  )
}

export function LibraryActions({
  teamId,
  userId,
  target,
  folder,
  canUpload,
  bot,
  onRefresh,
  onCreate,
}: Props) {
  const uploadInput = useRef<HTMLInputElement>(null)
  const importInput = useRef<HTMLInputElement>(null)
  const upload = useMutation(
    {
      mutationFn: ({ to, path, file }: { to: DriveTarget; path: string; file: File }) =>
        uploadDriveFile(teamId, to, path, file),
      onSuccess: (_, { to, path }) => {
        toast.success(t('File uploaded'))
        if (to.scope === 'bot')
          void queryClient.invalidateQueries({
            queryKey: [...queryKeys.team(teamId), 'mexerica-files', to.ref],
          })
        void queryClient.invalidateQueries({
          queryKey: [...queryKeys.team(teamId), 'drive', userId, 'files', to, path],
        })
      },
      onError: (error) => toast.apiError(t('Could not upload the file'), error),
    },
    queryClient,
  )
  const importing = useMutation(
    {
      mutationFn: importText,
      onError: () =>
        toast.error(t('Choose a UTF-8 .md or .txt file with up to 250,000 characters.')),
    },
    queryClient,
  )

  return (
    <div className="flex flex-wrap items-center gap-2">
      {bot && <BotManager teamId={teamId} bot={bot} onRefresh={onRefresh} />}
      {canUpload && target && (
        <>
          <input
            hidden
            ref={uploadInput}
            aria-label={t('Upload file')}
            type="file"
            onChange={(event) => {
              const file = event.target.files?.[0]

              event.target.value = ''
              if (!file) return
              if (file.size > MAX_DRIVE_UPLOAD) {
                toast.error(t('Choose a file up to 100 MiB.'))

                return
              }
              upload.mutate({ to: target, path: folder, file })
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={upload.isPending}
            onClick={() => uploadInput.current?.click()}
          >
            <Upload className="size-3.5" />
            {upload.isPending ? t('Uploading…') : t('Upload file')}
          </Button>
        </>
      )}
      <input
        hidden
        ref={importInput}
        type="file"
        aria-label={t('Import document')}
        accept=".md,.txt"
        onChange={(event) => {
          const file = event.target.files?.[0]

          event.target.value = ''
          if (file)
            importing.mutate(file, {
              onSuccess: (result) => onCreate({ kind: 'import', ...result }),
            })
        }}
      />
      <Button
        variant="secondary"
        size="sm"
        disabled={importing.isPending}
        onClick={() => importInput.current?.click()}
      >
        <FileUp className="size-3.5" />
        {t('Import .md or .txt')}
      </Button>
      <Button size="sm" onClick={() => onCreate({ kind: 'blank' })}>
        <Plus className="size-4" />
        {t('New document')}
      </Button>
    </div>
  )
}

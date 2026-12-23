// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation } from '@tanstack/react-query'
import { FileUp, FolderPlus, Plus, Upload } from 'lucide-react'
import { useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { BotFilesView } from '../files/BotFiles'
import { useStorageCapabilities } from '../files/use-bot-files'

import { importText } from './library'

import type { Source } from './CreateDocument'
import type { DriveUpload } from './useDriveUpload'

type Props = {
  teamId: string
  upload?: DriveUpload
  canCreate: boolean
  onNewFolder?: () => void
  /** Only the ways to start, for an empty folder. */
  short?: boolean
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
  upload,
  canCreate,
  onNewFolder,
  bot,
  onRefresh,
  onCreate,
  short,
}: Props) {
  const uploadInput = useRef<HTMLInputElement>(null)
  const importInput = useRef<HTMLInputElement>(null)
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
      {bot && !short && <BotManager teamId={teamId} bot={bot} onRefresh={onRefresh} />}
      {onNewFolder && (
        <Button variant="secondary" size="sm" onClick={onNewFolder}>
          <FolderPlus className="size-3.5" />
          {t('New folder')}
        </Button>
      )}
      {upload && (
        <>
          <input
            hidden
            multiple
            ref={uploadInput}
            aria-label={t('Upload file')}
            type="file"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])]

              event.target.value = ''
              upload.send(files)
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={upload.uploading}
            onClick={() => uploadInput.current?.click()}
          >
            <Upload className="size-3.5" />
            {upload.uploading ? t('Uploading…') : t('Upload file')}
          </Button>
        </>
      )}
      {canCreate && (
        <>
          {!short && (
            <>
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
            </>
          )}
          <Button size="sm" onClick={() => onCreate({ kind: 'blank' })}>
            <Plus className="size-4" />
            {t('New document')}
          </Button>
        </>
      )}
    </div>
  )
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { File, Paperclip, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { isImageAttachmentPath } from '../../components/agent/panel/attachments'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'
import { usePrivateMediaCovered } from '../broadcast-mode/usePrivateMediaCovered'

import { photoIds } from './photoText'
import { PrivateMediaPosition } from '../broadcast-mode/mediaLabel'

import type { AnswerFiles } from './useAnswerFiles'

export function AnswerFilesRow({
  index,
  upload,
  text,
}: {
  index: number
  upload: AnswerFiles
  text: string
}) {
  if (!upload.available) return null

  const images = [...new Set(photoIds(text))]

  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      {upload.files
        .filter((file) => file.index === index)
        .map((file, position, rows) => {
          const expired = upload.expired(file)
          const uploading = file.state === 'uploading'
          const number = images.indexOf(file.id) + 1

          return (
            <div
              key={file.id}
              className="surface-muted flex w-full min-w-0 flex-wrap items-center gap-1.5 rounded-lg p-1.5 text-[12px]"
            >
              <PrivateMediaPosition value={rows.length > 1 ? position + 1 : undefined}>
                <AnswerFilePreview key={file.transferId} path={file.path} />
              </PrivateMediaPosition>
              <AnswerFileName
                path={file.path}
                name={file.name}
                prefix={number > 0 ? `${t('Image')} #${String(number)}` : ''}
              />
              {uploading && (
                <progress
                  value={file.progress}
                  max={100}
                  className="w-12"
                  aria-label={t('Uploading…')}
                />
              )}
              {(file.state === 'failed' || expired) && (
                <span role="status" className="text-tertiary">
                  {t('Upload failed')}
                </span>
              )}
              {file.state === 'ready' && !expired && (
                <span className="text-tertiary">{t('Ready')}</span>
              )}
              {(file.state === 'failed' || expired) && (
                <Button size="xs" variant="ghost" onClick={() => upload.retry(file)}>
                  {t('Retry')}
                </Button>
              )}
              <Button size="xs" variant="ghost" onClick={() => void upload.choose(index, file.id)}>
                {t('Replace')}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-label={t('Remove')}
                onClick={() => upload.remove(file.id)}
              >
                <X aria-hidden className="size-3.5" />
              </Button>
            </div>
          )
        })}
      <Button
        size="sm"
        variant="ghost"
        disabled={upload.total >= upload.limit}
        onClick={() => void upload.choose(index)}
      >
        <Paperclip aria-hidden className="size-3.5" />
        {t('Attach files')}
      </Button>
    </div>
  )
}

/** A covered picture is not named: the number, or the word for it, tells the rows apart. */
function AnswerFileName({ path, name, prefix }: { path: string; name: string; prefix: string }) {
  const covered = usePrivateMediaCovered(path) && isImageAttachmentPath(path)

  return (
    <span className="min-w-0 flex-1 break-all" title={covered ? undefined : name}>
      {covered ? prefix || t('Image') : prefix ? `${prefix} · ${name}` : name}
    </span>
  )
}

function AnswerFilePreview({ path }: { path: string }) {
  const [url, setUrl] = useState<string>()

  useEffect(() => {
    if (!window.api?.readImageAttachment || !isImageAttachmentPath(path)) return
    let open = true

    void api.readImageAttachment(path).then(
      (image) => {
        if (open) setUrl(image?.url)
      },
      // The filename and upload controls remain usable without a local preview.
      () => {},
    )

    return () => {
      open = false
    }
  }, [path])

  return url ? (
    <PrivateMedia itemKey={path} compact className="block size-9 shrink-0">
      <img
        src={url}
        alt=""
        className="size-9 shrink-0 rounded-md border border-line-control object-cover"
        onError={() => setUrl(undefined)}
      />
    </PrivateMedia>
  ) : (
    <File aria-hidden className="size-3.5 shrink-0 text-tertiary" />
  )
}

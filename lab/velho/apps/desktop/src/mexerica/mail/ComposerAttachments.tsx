// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Paperclip, X } from 'lucide-react'
import { useRef } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { formatBytes } from '../../views/cloud/shared'

import { MAIL_LIMITS } from '../../../shared/mexerica/mail-contract'

import type { MailAttachment } from '../../../shared/mexerica/mail-contract'

const megabytes = (bytes: number) => `${String(bytes / 1024 / 1024)} MB`

/** The first limit the files would pass, said before anything is uploaded. */
function attachmentProblem(current: MailAttachment[], files: File[]): string | null {
  const total = [...current.map((item) => item.bytes), ...files.map((file) => file.size)]

  if (files.some((file) => file.size > MAIL_LIMITS.attachmentBytes))
    return t('Each file can be up to {size}.', { size: megabytes(MAIL_LIMITS.attachmentBytes) })
  if (total.length > MAIL_LIMITS.attachments)
    return t('An email can have up to {count} files.', { count: MAIL_LIMITS.attachments })
  if (total.reduce((sum, bytes) => sum + bytes, 0) > MAIL_LIMITS.attachmentsBytes)
    return t('Together, the files can be up to {size}.', {
      size: megabytes(MAIL_LIMITS.attachmentsBytes),
    })

  return null
}

export function ComposerAttachments({
  attachments,
  disabled,
  onAdd,
  onRemove,
}: {
  attachments: MailAttachment[]
  disabled: boolean
  onAdd: (files: File[]) => void
  onRemove: (attachmentId: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)

  return (
    <div className="flex shrink-0 flex-col items-start gap-1">
      {attachments.length > 0 && (
        <ul aria-label={t('Attachments')} className="max-h-28 w-full space-y-1 overflow-y-auto">
          {attachments.map((attachment) => (
            <li key={attachment.id} className="flex items-center gap-2 text-[12.5px]">
              <Paperclip className="h-3.5 w-3.5 shrink-0 text-tertiary" aria-hidden />
              <span dir="auto" className="min-w-0 truncate text-primary" title={attachment.name}>
                {attachment.name}
              </span>
              <span className="shrink-0 tabular-nums text-tertiary">
                {formatBytes(attachment.bytes)}
              </span>
              <IconButton
                size="sm"
                label={t('Remove {name}', { name: attachment.name })}
                icon={<X aria-hidden />}
                disabled={disabled}
                onClick={() => onRemove(attachment.id)}
              />
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]

          event.target.value = ''
          if (!files.length) return
          const problem = attachmentProblem(attachments, files)

          if (problem) toast.error(t("Couldn't attach the file"), problem)
          else onAdd(files)
        }}
      />
      <Button size="sm" variant="ghost" disabled={disabled} onClick={() => input.current?.click()}>
        <Paperclip className="h-3.5 w-3.5" aria-hidden />
        {t('Attach file')}
      </Button>
    </div>
  )
}

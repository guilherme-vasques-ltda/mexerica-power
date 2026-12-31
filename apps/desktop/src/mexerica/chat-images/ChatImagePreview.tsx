import { Trash2 } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { chatImageDate, chatImageOrigin } from './chatImageCopy'
import { useChatImageUrl } from './useChatImageUrl'

import type { ChatImageAttachment, ChatImageScope } from '../../../shared/mexerica/chat-images'

export function ChatImagePreview({
  scope,
  attachment,
  number,
  canEdit,
  full,
  onBack,
  onEdit,
  onDeleted,
}: {
  scope: ChatImageScope
  attachment: ChatImageAttachment | undefined
  number: number
  canEdit: boolean
  full: boolean
  onBack: () => void
  onEdit: () => void
  onDeleted: () => Promise<void>
}) {
  const image = useChatImageUrl(scope, attachment?.id)
  const [asking, ask] = useState(false)
  const missing = !attachment || image.missing

  async function remove() {
    if (!attachment) return
    const removed = await window.api.imageStudioDelete(scope, attachment.id).catch(() => false)

    if (!removed) {
      toast.error(t('Could not delete the image.'))

      return
    }
    await onDeleted()
  }

  return (
    <>
      <ModalBody className="space-y-2">
        <div className="flex aspect-square max-h-[50vh] w-full items-center justify-center overflow-hidden rounded-lg border border-line-control bg-surface-sunken">
          {missing ? (
            <p role="status" className="px-6 text-center text-[13px] text-secondary">
              {t('This image is no longer on this computer.')}
            </p>
          ) : image.url ? (
            <PrivateMedia itemKey={attachment.id} className="block size-full">
              <img
                src={image.url}
                alt={t('Image {number}, created {date}', {
                  number,
                  date: chatImageDate(attachment.createdAt),
                })}
                className="size-full object-contain"
              />
            </PrivateMedia>
          ) : (
            <p role="status" className="text-[13px] text-secondary">
              {t('Loading…')}
            </p>
          )}
        </div>
        {attachment && (
          <p className="text-[12px] text-tertiary">
            {t('Image {number}', { number })} · {chatImageDate(attachment.createdAt)}
            {chatImageOrigin(attachment) && <> · {chatImageOrigin(attachment)}</>}
          </p>
        )}
      </ModalBody>
      <ModalFooter
        status={
          !missing && (
            <Button variant="ghost" size="sm" onClick={() => ask(true)}>
              <Trash2 aria-hidden className="size-3.5" />
              {t('Delete image')}
            </Button>
          )
        }
      >
        <Button variant="ghost" size="sm" onClick={onBack}>
          {t('Back')}
        </Button>
        <Button size="sm" disabled={missing || !canEdit} onClick={onEdit}>
          {t('Edit this image')}
        </Button>
      </ModalFooter>
      {full && !missing && (
        <p className="-mt-2 px-5 pb-4 text-right text-[12px] text-tertiary">
          {t('Limit reached. Delete an image to create another.')}
        </p>
      )}
      <ConfirmDialog
        open={asking}
        destructive
        title={t('Delete this image?')}
        description={t('It is removed from this computer only. This cannot be undone.')}
        confirmLabel={t('Delete image')}
        onConfirm={remove}
        onClose={() => ask(false)}
      />
    </>
  )
}

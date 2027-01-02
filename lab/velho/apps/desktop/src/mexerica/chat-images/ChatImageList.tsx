import { ChevronRight, ImageIcon } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalEmpty, ModalFooter } from '../dialog/ModalLayout'

import { CHAT_IMAGE_LIMIT, chatImageDate } from './chatImageCopy'

import type { ChatImageCatalog } from '../../../shared/mexerica/chat-images'
import type { ReactNode } from 'react'

export function ChatImageList({
  catalog,
  canCreate,
  direct = false,
  full,
  connection,
  onOpen,
  onCreate,
  onClose,
}: {
  catalog: ChatImageCatalog | null
  canCreate: boolean
  direct?: boolean
  full: boolean
  connection?: ReactNode
  onOpen: (id: string) => void
  onCreate: () => void
  onClose: () => void
}) {
  if (!catalog) {
    return (
      <>
        <ModalBody>
          <ModalEmpty title={t('Images are not available here')}>
            {t('Create or edit images works only in your own conversations in this app.')}
          </ModalEmpty>
        </ModalBody>
        <ModalFooter>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t('Close')}
          </Button>
        </ModalFooter>
      </>
    )
  }
  let reason = t('{count} of {limit} images', {
    count: catalog.attachments.length,
    limit: CHAT_IMAGE_LIMIT,
  })

  if (full) reason = t('Limit reached. Delete an image to create another.')
  else if (!catalog.providers.length && !direct) {
    if (catalog.modelAccess === 'denied') reason = t('Selected credential does not have permission')
    else if (catalog.modelAccess === 'no_models') reason = t('No matching models')
    else if (catalog.modelAccess === 'check_failed') reason = t('Could not load models')
    else reason = t('Connect an OpenAI API account in “Connect your AI” to create images.')
  }

  return (
    <>
      <ModalBody className="space-y-3">
        <p className="text-[12.5px] leading-5 text-secondary">
          {t(
            'Images stay only on this computer. They are not added to the history others see and do not sync.',
          )}
        </p>
        {connection}
        {catalog.attachments.length === 0 ? (
          <ModalEmpty title={t('No images yet')}>
            {t('The images you create in this conversation appear here.')}
          </ModalEmpty>
        ) : (
          <ul className="max-h-[min(360px,45vh)] divide-y divide-line-control/60 overflow-y-auto rounded-lg border border-line-control scrollbar-thin">
            {catalog.attachments.map((item, index) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
                  onClick={() => onOpen(item.id)}
                >
                  <ImageIcon aria-hidden className="size-4 shrink-0 text-tertiary" />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-main">
                    {t('Image {number}', { number: index + 1 })}
                  </span>
                  <span className="text-[12px] tabular-nums text-tertiary">
                    {chatImageDate(item.createdAt)}
                  </span>
                  <ChevronRight aria-hidden className="size-3.5 text-tertiary" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </ModalBody>
      <ModalFooter status={<span role="status">{reason}</span>}>
        <Button variant="ghost" size="sm" onClick={onClose}>
          {t('Close')}
        </Button>
        <Button size="sm" disabled={!canCreate} onClick={onCreate}>
          {t('New image')}
        </Button>
      </ModalFooter>
    </>
  )
}

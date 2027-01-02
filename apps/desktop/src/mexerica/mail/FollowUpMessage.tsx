import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { FollowUpButton } from './FollowUpButton'
import { MessageFrame } from './MessageFrame'
import { StockReply } from './StockReply'

import type { Message } from '../../../shared/mexerica/mail-contract'
import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'
import type { MailScope } from './client'

export function FollowUpMessage({
  source,
  item,
  scope,
  managed,
  reviewedCheck,
  draft,
  setDraft,
  close,
}: {
  source: Message
  item: FollowUpCard
  scope: MailScope
  managed: boolean
  reviewedCheck?: string
  draft?: string
  setDraft: (value: string) => void
  close: () => void
}) {
  return (
    <Modal
      open
      title={source.subject}
      onClose={close}
      footer={
        <ModalFooter>
          <FollowUpButton
            message={source}
            scope={scope}
            address={item.address}
            current={item}
            managed={managed}
            reviewedCheck={reviewedCheck}
            onClose={close}
          />
        </ModalFooter>
      }
    >
      <ModalBody>
        <div className="mb-2 text-xs text-secondary">
          <p>
            {t('From')} · <bdi>{source.from[0]?.address}</bdi>
          </p>
          <p>
            {t('To')} · <bdi>{source.to[0]?.address}</bdi>
          </p>
        </div>
        {item.stockNotice?.proof && (
          <StockReply
            key={JSON.stringify([
              item.version,
              item.stockNotice.token,
              item.stockNotice.proof.episode,
              item.stockNotice.proof.revision,
            ])}
            item={item}
            scope={scope}
            source={source}
          />
        )}
        {draft !== undefined && (
          <div className="space-y-1">
            <textarea
              className={`${fieldClass} min-h-20 py-1`}
              aria-label={t('Draft')}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <Button
              variant="ghost"
              size="xs"
              disabled={!draft}
              onClick={() => {
                void navigator.clipboard.writeText(draft).then(
                  () => toast.success(t('Copied')),
                  () => toast.error(t('Could not copy')),
                )
              }}
            >
              {t('Copy')}
            </Button>
          </div>
        )}
        <div dir="auto" className="min-h-60 break-words whitespace-pre-wrap">
          {source.html === null ? source.text : <MessageFrame html={source.html} images={false} />}
        </div>
      </ModalBody>
    </Modal>
  )
}

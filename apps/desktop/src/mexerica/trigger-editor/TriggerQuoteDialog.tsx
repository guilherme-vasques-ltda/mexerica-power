import { Modal } from '../../components/Modal'
import { t } from '../../i18n'
import { ModalBody } from '../dialog/ModalLayout'

import type { AgentTriggerQuote } from '../../api/agent-trigger-types'

export function TriggerQuoteDialog({
  quote,
  onClose,
}: {
  quote?: AgentTriggerQuote
  onClose: () => void
}) {
  return (
    <Modal open={Boolean(quote)} title={t('Quote|quote')} onClose={onClose} width={580}>
      {quote && (
        <ModalBody className="space-y-2 pb-5">
          <p className="text-xs text-secondary">
            {t('Revision {number}', { number: quote.revision })}
          </p>
          <h3 className="break-words font-medium" dir="auto">
            {quote.title}
          </h3>
          <div className="whitespace-pre-wrap break-words leading-6" dir="auto">
            {quote.content}
          </div>
        </ModalBody>
      )}
    </Modal>
  )
}

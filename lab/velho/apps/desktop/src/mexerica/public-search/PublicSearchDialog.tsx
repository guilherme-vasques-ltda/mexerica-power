import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalEmpty, ModalFooter } from '../dialog/ModalLayout'

import { PublicSearchForm } from './PublicSearchForm'
import { PublicSearchReview } from './PublicSearchReview'
import { usePublicSearchFlow } from './usePublicSearchFlow'

import type { PublicSearchScope } from '../../../shared/mexerica/public-search'
import type { PublicSearchFormValue } from './PublicSearchForm'

function Done({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
  return (
    <>
      <ModalBody>
        <ModalEmpty title={title}>{text}</ModalEmpty>
      </ModalBody>
      <ModalFooter>
        <Button size="sm" onClick={onClose}>
          {t('Close')}
        </Button>
      </ModalFooter>
    </>
  )
}

/** Search the web, asked by the person: review the cost, then confirm once. */
export function PublicSearchDialog({
  scope,
  onClose,
  now = Date.now,
}: {
  scope: PublicSearchScope
  onClose: () => void
  now?: () => number
}) {
  const flow = usePublicSearchFlow(scope, now)
  const [form, setForm] = useState<PublicSearchFormValue>({ query: '', cost: '' })
  const { phase } = flow
  const busy = phase.kind === 'preparing' || phase.kind === 'confirming'

  function content() {
    if (phase.kind === 'accepted')
      return (
        <Done
          title={t('Search accepted')}
          text={t(
            'The search started and has not finished yet. The result appears in this chat. The actual cost is not known yet.',
          )}
          onClose={onClose}
        />
      )
    if (phase.kind === 'unknown')
      return (
        <Done
          title={t('Could not confirm the search')}
          text={t('It was not sent again. Check this chat before you try again.')}
          onClose={onClose}
        />
      )
    if (phase.kind === 'review' || phase.kind === 'confirming')
      return (
        <PublicSearchReview
          offer={phase.offer}
          confirming={phase.kind === 'confirming'}
          failure={phase.kind === 'review' ? phase.failure : undefined}
          now={now}
          onBack={flow.back}
          onReviewAgain={() => void flow.preview(phase.request)}
          onConfirm={() => void flow.confirm()}
        />
      )

    return (
      <PublicSearchForm
        value={form}
        preparing={phase.kind === 'preparing'}
        failure={phase.kind === 'form' ? phase.failure : undefined}
        onChange={setForm}
        onCancel={onClose}
        onReview={(request) => void flow.preview(request)}
      />
    )
  }

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      title={t('Search the web')}
      width={500}
      closeOnBackdrop={false}
      scrollResetKey={phase.kind}
    >
      {content()}
    </Modal>
  )
}

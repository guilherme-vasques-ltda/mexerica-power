import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalEmpty, ModalFooter } from '../dialog/ModalLayout'

import { metaPdfRunIssueText } from './copy'
import { MetaPdfAccount } from './MetaPdfAccount'
import { MetaPdfAsk } from './MetaPdfAsk'
import { MetaPdfReply } from './MetaPdfReply'
import { MetaPdfReview } from './MetaPdfReview'
import { useMetaPdfFlow } from './useMetaPdfFlow'

import type { MetaPdfWindowApi } from './api'

/** Ask Meta about one PDF: documents key, optional test, review of each send, transient answer. */
export function MetaPdfDialog({
  teamId,
  api,
  onClose,
  now = Date.now,
}: {
  teamId: string
  api: MetaPdfWindowApi
  onClose: () => void
  now?: () => number
}) {
  const flow = useMetaPdfFlow(teamId, api, now)
  const [question, setQuestion] = useState('')
  const { phase, connection, access } = flow
  const busy =
    phase.kind === 'running' ||
    (phase.kind === 'ask' && phase.preparing) ||
    (phase.kind === 'account' && Boolean(phase.busy))

  function content() {
    if (phase.kind === 'loading' || !connection)
      return (
        <ModalBody>
          <p role="status" className="flex items-center justify-center gap-2 py-6 text-tertiary">
            <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
            {t('Checking…')}
          </p>
        </ModalBody>
      )
    if (phase.kind === 'account')
      return (
        <MetaPdfAccount
          connection={connection}
          access={access}
          busy={phase.busy}
          issue={phase.issue}
          onCancel={onClose}
          onConnect={(key, payer) => void flow.connect(key, payer)}
          onTest={() => void flow.test()}
          onRevoke={() => void flow.revoke()}
          onContinue={flow.back}
        />
      )
    if (phase.kind === 'ask' && access)
      return (
        <MetaPdfAsk
          access={access}
          question={question}
          preparing={Boolean(phase.preparing)}
          issue={phase.issue}
          onChange={setQuestion}
          onManage={flow.manage}
          onCancel={onClose}
          onReview={() => void flow.preview(question)}
        />
      )
    if (phase.kind === 'review' || phase.kind === 'running')
      return (
        <MetaPdfReview
          offer={phase.offer}
          running={phase.kind === 'running'}
          issue={phase.kind === 'review' ? phase.issue : undefined}
          now={now}
          onBack={flow.back}
          onReviewAgain={() => void flow.preview(phase.offer.question)}
          onSend={() => void flow.run()}
        />
      )
    if (phase.kind === 'result')
      return <MetaPdfReply offer={phase.offer} result={phase.result} onClose={onClose} />

    return (
      <>
        <ModalBody>
          <ModalEmpty title={t('The reading did not finish')}>
            {phase.kind === 'stopped' ? metaPdfRunIssueText(phase.issue) : null}
          </ModalEmpty>
        </ModalBody>
        <ModalFooter>
          <Button size="sm" onClick={onClose}>
            {t('Close')}
          </Button>
        </ModalFooter>
      </>
    )
  }

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      title={t('Ask Meta about a PDF')}
      width={520}
      closeOnBackdrop={false}
      scrollResetKey={phase.kind}
    >
      {content()}
    </Modal>
  )
}

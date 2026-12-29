import { Modal } from '../components/Modal'
import { Button } from '../components/ui/button'
import { t } from '../i18n'
import { McpProbeFeedbackPanel } from '../views/connector-info/McpProbeFeedbackPanel'

import type { ProbeFeedback } from '../views/connector-info/mcpServerProbe'

export function SavedMcpCheck({
  name,
  feedback,
  onRetry,
  onEdit,
  onDone,
  onClose,
}: {
  name: string
  feedback: ProbeFeedback | null
  onRetry: () => void
  onEdit: () => void
  onDone: () => void
  onClose: () => void
}) {
  const ready = feedback?.kind === 'result' && feedback.result.ok

  return (
    <Modal
      open
      onClose={onClose}
      title={t('MCP server saved')}
      description={name}
      width={600}
      footer={
        <div className="flex items-center justify-between gap-2 px-5 py-3">
          <Button type="button" size="sm" variant="secondary" onClick={onEdit}>
            {t('Edit')}
          </Button>
          <div className="flex items-center gap-2">
            {!ready && feedback && (
              <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
                {t('Retry')}
              </Button>
            )}
            <Button type="button" size="sm" variant="primary" onClick={ready ? onDone : onClose}>
              {ready ? t('Done') : t('Close')}
            </Button>
          </div>
        </div>
      }
    >
      <div className="px-5 py-4" role="status" aria-busy={!feedback}>
        {feedback ? <McpProbeFeedbackPanel feedback={feedback} /> : t('Testing…')}
      </div>
    </Modal>
  )
}

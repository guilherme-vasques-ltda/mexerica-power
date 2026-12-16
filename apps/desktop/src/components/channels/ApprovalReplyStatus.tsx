import { t } from '../../i18n'

import type { ToolApprovalResult } from '../../api/agent-chat-types'

export function ApprovalReplyStatus({
  timedOut,
  sending,
  result,
  failed,
}: {
  timedOut?: boolean
  sending?: boolean
  result?: ToolApprovalResult
  failed?: boolean
}) {
  if (failed || result?.delivery === 'failed')
    return (
      <p role="alert" className="mt-1.5 text-[12px] text-status-danger">
        {t('Could not send your answer')}
      </p>
    )

  if (sending)
    return (
      <p role="status" className="mt-1.5 text-[12px] text-secondary">
        {t('Sending your answer…')}
      </p>
    )

  if (result?.late)
    return (
      <p role="status" className="mt-1.5 text-[12px] text-secondary">
        {t('Answered after the timeout')}
        {result.delivery === 'pending' && <> · {t('Your answer is queued for delivery.')}</>}
      </p>
    )

  if (timedOut)
    return (
      <p className="mt-1.5 text-[12px] text-secondary">
        {t('The tool stopped waiting. Nothing was run.')}
      </p>
    )

  return null
}

import { t } from '../../i18n'
import { PocketError } from '../../mexerica/pocket/PocketFacts'
import { PocketLine } from '../../mexerica/pocket/PocketLine'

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
    return <PocketError>{t('Could not send your answer')}</PocketError>

  if (sending)
    return (
      <p role="status" className="mt-2 text-[12.5px] text-secondary">
        {t('Sending your answer…')}
      </p>
    )

  if (result?.late)
    return (
      <PocketLine end="done" role="status">
        {t('Answered after the timeout')}
        {result.delivery === 'pending' && <> · {t('Your answer is queued for delivery.')}</>}
      </PocketLine>
    )

  if (timedOut)
    return <PocketLine end="over">{t('The tool stopped waiting. Nothing was run.')}</PocketLine>

  return null
}

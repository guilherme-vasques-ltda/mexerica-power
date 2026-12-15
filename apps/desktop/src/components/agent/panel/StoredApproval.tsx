import { useContext } from 'react'

import { t } from '../../../i18n'
import { ApprovalReplyStatus } from '../../channels/ApprovalReplyStatus'
import { useToolApproval } from '../../channels/useToolApproval'
import { Button } from '../../ui/button'

import { CardConversationContext } from './connectCardContext'

import type { AgentApprovalCard } from '../../../api/agent-input-request'

export function StoredApproval({ card }: { card: AgentApprovalCard }) {
  const conversation = useContext(CardConversationContext)
  const reply = useToolApproval(
    conversation?.sessionId ?? '',
    card.toolCallId,
    conversation?.teamId ?? '',
    card.waitId,
  )

  if (card.status === 'answered_in_chat')
    return <p className="mt-1.5 text-[12px] text-secondary">{t('Answered in chat')}</p>

  if (card.status === 'answered')
    return <ApprovalReplyStatus result={{ ok: true, late: true, delivery: card.delivery }} />

  if (card.status !== 'timed_out') return null

  return (
    <div className="mt-2 rounded-lg border border-warning/40 bg-warning/5 px-3 py-2.5">
      <ApprovalReplyStatus timedOut {...reply} />
      {conversation && card.canAnswer && !reply.result?.ok && (
        <div className="mt-2 flex flex-wrap gap-2" data-decision-card="">
          <Button
            size="sm"
            type="button"
            disabled={reply.sending}
            onClick={() => void reply.decide('allow')}
          >
            {t('Send approval')}
          </Button>
          <Button
            size="sm"
            type="button"
            variant="secondary"
            disabled={reply.sending}
            onClick={() => void reply.decide('reject')}
          >
            {t('Send denial')}
          </Button>
        </div>
      )}
    </div>
  )
}

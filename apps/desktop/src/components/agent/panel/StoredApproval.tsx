import { useContext } from 'react'

import { t } from '../../../i18n'
import { ExpiredApprovals } from '../../../mexerica/approvals/ExpiredApprovals'
import { PocketLine } from '../../../mexerica/pocket/PocketLine'
import { ApprovalReplyStatus } from '../../channels/ApprovalReplyStatus'
import { expiredApproval } from '../../channels/toolApprovals'

import { CardConversationContext } from './connectCardContext'

import type { AgentApprovalCard } from '../../../api/agent-input-request'

/** How a stored approval ended, under the step that asked it, which already says what it does. */
export function StoredApproval({ card }: { card: AgentApprovalCard }) {
  const conversation = useContext(CardConversationContext)

  if (card.status === 'answered_in_chat')
    return <PocketLine end="done">{t('Answered in chat')}</PocketLine>

  if (card.status === 'answered')
    return <ApprovalReplyStatus result={{ ok: true, late: true, delivery: card.delivery }} />

  if (card.status !== 'timed_out') return null
  if (!conversation || !card.canAnswer) return <ApprovalReplyStatus timedOut />

  return (
    <div className="mt-2">
      <ExpiredApprovals
        approvals={[expiredApproval(card)]}
        sessionId={conversation.sessionId}
        teamId={conversation.teamId}
        botName={conversation.name}
        named={false}
      />
    </div>
  )
}

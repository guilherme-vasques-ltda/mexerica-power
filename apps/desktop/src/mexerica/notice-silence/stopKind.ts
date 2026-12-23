import { isPlanProposalToolName } from '../../components/agent/planReference.ts'
import { isDecisionToolName } from '../../lib/inputRequestRefresh.ts'

import type { NoticeKind } from '../../../../../packages/notice-rule/src/notice-rule.ts'

type Part = { type: string; toolName?: string; state?: string }
type Message = { role: string; parts: readonly Part[] }

/**
 * What a stopped turn is about. A question or plan the last reply asked stays open whether or not
 * its call got a result: the answer comes as the person's next message.
 */
export function stopKindOf(
  outcome: 'finished' | 'failed' | 'ended-while-closed',
  messages: readonly Message[],
): NoticeKind {
  if (outcome === 'failed') return 'failed'
  const last = messages.findLast((message) => message.role === 'assistant')
  const waits = last?.parts.some(
    (part) =>
      part.type === 'tool' &&
      (part.state === 'approval-requested' ||
        isDecisionToolName(part.toolName) ||
        isPlanProposalToolName(part.toolName ?? '')),
  )

  return waits ? 'needs_you' : 'finished'
}

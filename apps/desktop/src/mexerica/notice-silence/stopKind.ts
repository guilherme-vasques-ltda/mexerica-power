import { isPlanProposalToolName } from '../../components/agent/planReference.ts'
import { isDecisionToolName } from '../../lib/inputRequestRefresh.ts'
import { failureReason } from '../turn-failure/reason.ts'

import type { NoticeKind } from '../../../../../packages/notice-rule/src/notice-rule.ts'

type Part = { type: string; text?: string; toolName?: string; state?: string }
type Message = { role: string; parts: readonly Part[] }

type Outcome = { kind: 'finished' | 'ended-while-closed' } | { kind: 'failed'; cause: string }

/** A question or plan stays open whether or not its call got a result: the answer comes as the
 *  person's next message. */
const waits = (message: Message | undefined) =>
  message?.role === 'assistant' &&
  message.parts.some(
    (part) =>
      part.type === 'tool' &&
      (part.state === 'approval-requested' ||
        isDecisionToolName(part.toolName) ||
        isPlanProposalToolName(part.toolName ?? '')),
  )

/** The transcript shows an answer: text after the last tool call of its last message. */
function answered(message: Message | undefined): boolean {
  if (message?.role !== 'assistant') return false
  const lastTool = message.parts.findLastIndex((part) => part.type === 'tool')

  return message.parts.slice(lastTool + 1).some((part) => part.type === 'text' && part.text?.trim())
}

/**
 * What a stopped turn is about. When nothing here says why a closed conversation stopped, it counts
 * as waiting for the person: a request to use the computer is not in the transcript.
 */
export function stopKindOf(outcome: Outcome, messages: readonly Message[]): NoticeKind {
  const last = messages.at(-1)

  if (outcome.kind === 'failed')
    return waits(last) || failureReason(outcome.cause) === 'auth' ? 'needs_you' : 'failed'
  if (waits(messages.findLast((message) => message.role === 'assistant'))) return 'needs_you'

  return outcome.kind === 'finished' || answered(last) ? 'finished' : 'needs_you'
}

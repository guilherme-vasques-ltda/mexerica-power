// What is paid is what the card showed. A yes to a payment is written down with a mark of the exact
// call, and one call uses it up as it leaves. A call that is not the approved one waits for a new card.
import { agentConversations } from '@/lib/agent/db/shared'

import { leavingOf } from '../berga/sent-kind'
import { plain, shownCall } from '../berga/sent-line'
import { accountLanguage } from '../push-copy'

import { askPayment, heldPayment } from './ask'
import { CHANGED } from './copy'
import { hashed } from './mark'

import type { ApprovalCard } from '../decision-cards/store'

const NOT_AS_APPROVED =
  'Not done: this payment is not the one the person approved, and they did not approve it as it is now. Do not ask again ' +
  'and do not do it another way. Tell the person what changed and wait for them.'

const unused = { 'payment.tool': { $exists: true }, 'payment.usedAt': { $exists: false } }

async function approvedPayments(sessionId: string, tool: string): Promise<ApprovalCard[]> {
  const row = await agentConversations().findOne(
    { sessionId, approvalCards: { $elemMatch: { ...unused, decision: 'allow' } } },
    { projection: { approvalCards: 1 } },
  )
  const name = plain(tool)

  return (row?.approvalCards ?? []).filter(
    ({ payment, decision, status }) =>
      payment &&
      !payment.usedAt &&
      decision === 'allow' &&
      status === 'finished' &&
      (payment.tool.endsWith(name) || name.endsWith(payment.tool)),
  )
}

/** One yes lets one payment out, also when two leave at once. */
async function use(sessionId: string, { waitId }: ApprovalCard) {
  const { modifiedCount } = await agentConversations().updateOne(
    { sessionId, approvalCards: { $elemMatch: { ...unused, waitId } } },
    { $set: { 'approvalCards.$.payment.usedAt': new Date() } },
  )

  return modifiedCount === 1
}

/**
 * Called right before a call leaves: undefined when it may go, or what the Agent is told when the
 * person approved another payment and did not approve this one.
 */
export async function notAsApproved(
  who: { userId: string; sessionId: string },
  tool: string,
  args: unknown,
  service?: string,
  ask = askPayment,
): Promise<string | undefined> {
  if (leavingOf(tool, args)?.kind !== 'pay') return undefined
  const call = hashed(who.sessionId, args)

  for (;;) {
    const approved = await approvedPayments(who.sessionId, tool)
    const same = approved.find(({ payment }) => payment!.calls.includes(call))
    const card = same ?? approved.at(-1)

    if (!card) return undefined
    if (!(await use(who.sessionId, card))) continue
    if (same) return undefined
    const words = CHANGED[await accountLanguage(who.userId)]
    const answer = await ask(
      who,
      shownCall(tool, args, words),
      heldPayment(tool, args, 'changed', service),
    ).catch(() => 'rejected' as const)

    return answer === 'approved' ? undefined : NOT_AS_APPROVED
  }
}

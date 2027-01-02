// An approval whose computer or agent went away before anyone answered it. Its call never ran, so the
// person may still answer, and their yes lets that same call run once when the agent makes it again.
import { mexericaKeptYesEnabled } from '@/config/mexerica-crash-recovery'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { hasWaitingMessageFrom } from '@/lib/agent/pending-queue'

import { TURN_LOST_ID } from '../local-turn-disconnect'
import { hashed } from '../payment-card/mark'

import { markApprovalRuntimeReleased, waitingCard } from './store'

import type { ApprovalCard, WaitAddress } from './store'
import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-permission'

export type KeptMarks = {
  /** Tells the exact call without keeping what it says: the tool, all it was given, where it runs. */
  call?: string
  /** The connection dropped before anyone answered, and the card still shows what it asked. */
  cut?: true
  /** The call its yes let run, in place of the one that was cut. */
  spentBy?: string
}

/** What the computer answers for a request whose agent ended before anyone did. */
export const RUNTIME_CANCELLED = 'runtime_cancelled'

type Asking = { userId: string; sessionId: string; toolCallId: string; call: string }

/** Undefined for a call that does not say what it was given: another one would look the same. */
export async function callMark(
  sessionId: string,
  { title, kind, rawInput, realPath, diffs, grantRoot }: OpenAbPermissionRequest['toolCall'],
): Promise<string | undefined> {
  const given = rawInput && typeof rawInput === 'object' ? Object.keys(rawInput).length : rawInput

  if (!mexericaKeptYesEnabled() || (!given && !diffs)) return undefined
  const at = await agentConversations().findOne(
    { sessionId },
    { projection: { runtimeId: 1, workspace: 1 } },
  )

  if (!at?.runtimeId) return undefined

  return hashed(sessionId, [
    at.runtimeId,
    at.workspace,
    title,
    kind,
    rawInput,
    realPath,
    diffs,
    grantRoot,
  ])
}

/**
 * Leaves an unanswered card for the person to answer: its request is gone, so nothing can run from it.
 * Only one that tells its exact call and still shows it; any other closes as before.
 */
export async function cutApproval(wait: WaitAddress, now = new Date()): Promise<boolean> {
  if (!mexericaKeptYesEnabled()) return false
  const { matchedCount } = await agentConversations().updateOne(
    {
      sessionId: wait.sessionId,
      approvalCards: {
        $elemMatch: {
          ...waitingCard(wait),
          yesAt: { $exists: false },
          call: { $exists: true },
          action: { $exists: true },
        },
      },
    },
    {
      $set: {
        'approvalCards.$.status': 'timed_out',
        'approvalCards.$.resolvedAt': now,
        'approvalCards.$.timedOutAt': now,
        'approvalCards.$.cut': true,
      },
    },
  )

  return matchedCount > 0
}

/** The card a yes may be used up from: the last one that asked for this call, and not for one asked again. */
function usable(cards: ApprovalCard[], { userId, toolCallId, call }: Asking) {
  const same = cards.filter((card) => card.call === call || card.toolCallId === toolCallId)
  const last = same.reduce<ApprovalCard | undefined>(
    (newest, card) => (newest && newest.askedAt > card.askedAt ? newest : card),
    undefined,
  )

  return last?.cut &&
    last.call === call &&
    last.toolCallId !== toolCallId &&
    last.actorUserId === userId &&
    last.status === 'answered' &&
    last.decision === 'allow' &&
    !last.unconfirmed
    ? last
    : undefined
}

/**
 * Uses up the yes kept for this exact call, in the turn that yes started and before anything else the
 * person says. What it returns is called once the answer left for the computer: until then a server
 * that dies leaves it in doubt, as any other yes. Without one, the card of the cut call closes, as a
 * new one takes its place.
 */
export async function spendKeptYes(
  asking: Asking & { ownerUserId: string },
): Promise<(() => void) | undefined> {
  const { userId, ownerUserId, sessionId, toolCallId, call } = asking
  const row = await agentConversations().findOne(
    { sessionId, 'approvalCards.cut': true },
    { projection: { approvalCards: 1 } },
  )
  const card = usable(row?.approvalCards ?? [], asking)

  if (card?.messageId && (await saidLast(sessionId, card.messageId))) {
    const waiting = await hasWaitingMessageFrom(ownerUserId, sessionId, userId)
    const { matchedCount } = waiting
      ? { matchedCount: 0 }
      : await agentConversations().updateOne(
          {
            sessionId,
            approvalCards: {
              $elemMatch: { waitId: card.waitId, status: 'answered', decision: 'allow', cut: true },
            },
          },
          {
            $set: {
              'approvalCards.$.status': 'finished',
              'approvalCards.$.resolvedAt': new Date(),
              'approvalCards.$.delivery': 'delivered',
              'approvalCards.$.spentBy': toolCallId,
            },
            $unset: { 'approvalCards.$.cut': '', 'approvalCards.$.runtimeReleased': '' },
          },
        )

    if (matchedCount > 0)
      return () => {
        void markApprovalRuntimeReleased({ sessionId, userId, waitId: card.waitId }).catch(
          () => undefined,
        )
      }
  }
  if (row)
    await agentConversations().updateOne(
      { sessionId },
      {
        $set: { 'approvalCards.$[card].status': 'finished' },
        $unset: { 'approvalCards.$[card].action': '', 'approvalCards.$[card].cut': '' },
      },
      {
        arrayFilters: [
          {
            'card.cut': true,
            'card.status': 'timed_out',
            $or: [{ 'card.call': call }, { 'card.toolCallId': toolCallId }],
          },
        ],
      },
    )

  return undefined
}

/** Whether the message that told the agent of the yes is still the last thing it was told: the notice of the crash, which may come after, is for people. */
async function saidLast(sessionId: string, messageId: string) {
  const [last] = await agentMessages()
    .find(
      { sessionId, role: 'user', messageId: { $not: TURN_LOST_ID } },
      { projection: { messageId: 1 } },
    )
    .sort({ index: -1 })
    .limit(1)
    .toArray()

  return last?.messageId === messageId
}

/** The person wrote something after their yes: what they allowed before it asks again. */
export async function dropKeptYeses(sessionId: string, actorUserId: string, before: Date) {
  const kept = { cut: true as const, status: 'answered' as const, actorUserId }

  await agentConversations().updateOne(
    { sessionId, approvalCards: { $elemMatch: kept } },
    { $unset: { 'approvalCards.$[card].cut': '' } },
    {
      arrayFilters: [
        {
          'card.cut': true,
          'card.status': 'answered',
          'card.actorUserId': actorUserId,
          'card.resolvedAt': { $lte: before },
        },
      ],
    },
  )
}

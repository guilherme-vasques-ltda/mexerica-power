import { api } from '../../api'
import { cardReplyId } from '../../components/agent/panel/replyTarget'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { refreshInputRequests } from '../../lib/inputRequestRefresh'

import { returnTime } from './snooze'
import { dropUnsent } from './unsentAnswers'

import type { DecisionCardRef, ReplyQuestion } from '../../components/agent/panel/replyTarget'

/**
 * Dismisses an open question from its card: no message is sent, and the agent
 * that asked is told it was dismissed, and why when `reason` is given. Every list of open questions, the Inbox
 * and a Bot's chat alike, catches up on the refresh this starts, which also
 * drops one that was already gone. False, with why, when it could not be withdrawn.
 */
export async function dismissQuestion(
  teamId: string | undefined,
  sessionId: string,
  requestId: string,
  reason?: string,
): Promise<boolean> {
  try {
    await api.agentResolveDecision(sessionId, requestId, teamId, 'dismissed', reason || undefined)
    dropUnsent(requestId)

    return true
  } catch (error) {
    toast.apiError(t('Could not dismiss question'), error, {
      fallback: t('Check your connection and try again.'),
    })

    return false
  } finally {
    refreshInputRequests()
  }
}

/**
 * Snoozes an open question out of its owner's Inbox until `until`, or brings it
 * back with null. It stays open in its chat and the agent is not told.
 */
export async function snoozeQuestion(
  teamId: string | undefined,
  sessionId: string,
  requestId: string,
  until: Date | null,
): Promise<boolean> {
  try {
    await api.agentSnoozeDecision(sessionId, requestId, teamId, until?.toISOString() ?? null)
    if (until) toast.success(t('Snoozed until {time}', { time: returnTime(until.toISOString()) }))

    return true
  } catch (error) {
    toast.apiError(
      until ? t('Could not snooze question') : t('Could not unsnooze question'),
      error,
      { fallback: t('Check your connection and try again.') },
    )

    return false
  } finally {
    refreshInputRequests()
  }
}

/** Mexerica (MEP-1740): asks for a question in other words. It stays open, unanswered. */
export async function explainQuestion(
  teamId: string | undefined,
  sessionId: string,
  requestId: string,
): Promise<boolean> {
  try {
    await api.agentExplainDecision(sessionId, requestId, teamId)

    return true
  } catch (error) {
    toast.apiError(t('Could not ask for an explanation'), error, {
      fallback: t('Check your connection and try again.'),
    })

    return false
  } finally {
    refreshInputRequests()
  }
}

/**
 * A conversation's cards dismissed, snoozed or unsnoozed through the server, each naming
 * the open request it shows. Only the owner snoozes: it is their Inbox it leaves.
 */
export function cardAsides(
  teamId: string | undefined,
  { sessionId, readOnly, foreign }: { sessionId: string; readOnly?: boolean; foreign?: boolean },
  questions: readonly ReplyQuestion[] | undefined,
) {
  const owner = !readOnly && !foreign

  return {
    dismiss: (card: DecisionCardRef, reason?: string) =>
      dismissQuestion(teamId, sessionId, cardReplyId(card, questions), reason),
    explain: (card: DecisionCardRef) =>
      explainQuestion(teamId, sessionId, cardReplyId(card, questions)),
    snooze: owner
      ? (card: DecisionCardRef, until: Date) =>
          void snoozeQuestion(teamId, sessionId, cardReplyId(card, questions), until)
      : undefined,
    unsnooze: owner
      ? (card: DecisionCardRef) =>
          void snoozeQuestion(teamId, sessionId, cardReplyId(card, questions), null)
      : undefined,
  }
}

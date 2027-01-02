import { config } from '@/config'

import { answersFor } from './brief-learning'
import { mayInterrupt } from './brief-policy'
import { canReplyTo, noticeReplyRevision } from './brief-reply'

import type { BriefPreferences } from './brief-policy'
import type { BriefScope } from './brief-store'
import type { BergaBriefItem, BriefDeps, Listed } from './brief-types'

/** Keeps links the person may open, applies quiet hours, focus and silence. */
export async function finalItems(
  drafts: Listed[],
  scope: BriefScope,
  preferences: BriefPreferences,
  deps: BriefDeps,
  now: Date,
): Promise<BergaBriefItem[]> {
  // A card links only a conversation the person still owns in this team.
  const linked = await deps.ownSessions(scope, [
    ...new Set(drafts.flatMap((draft) => (draft.sessionId ? [draft.sessionId] : []))),
  ])
  const interruptible = mayInterrupt(preferences, now, await deps.silencedUntil(scope.userId))

  return drafts
    .map((item) => {
      const {
        critical,
        dismissed: _d,
        answered: _a,
        ruleKey,
        subject: _s,
        sourceTitle: _t,
        sessionId,
        ...draft
      } = item
      const linkedSession = sessionId && linked.has(sessionId)

      return {
        ...draft,
        ...(ruleKey ? { answers: answersFor(draft.kind) } : {}),
        ...(linkedSession ? { sessionId } : {}),
        ...(config.mexericaBergaNoticeReplies && (!sessionId || linkedSession) && canReplyTo(item)
          ? { replyRevision: noticeReplyRevision(item) }
          : {}),
        urgent: critical && interruptible,
        held: critical && !interruptible,
      }
    })
    .sort(
      (a, b) =>
        Number(b.urgent) - Number(a.urgent) ||
        Number(b.held) - Number(a.held) ||
        b.at.localeCompare(a.at),
    )
}

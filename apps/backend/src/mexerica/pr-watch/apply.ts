import { logEvent } from '@/lib/observability'

import { ciGuidance } from './ci-guidance'
import { decidePrWatch, MAX_AUTO_FIXES } from './policy'
import { pushPrWatchNotice } from './push'
import { claimPrWatch } from './store'

import type { AgentConversation } from '@/lib/agent/db'
import type { PullHealth, SettledCi } from '@/lib/agent/github-pull-health'
import type { SessionResource } from '@/lib/agent/session-resources'

const HEALTH_WORDS: Record<PullHealth, string> = {
  checks_failed: 'checks failed',
  changes_requested: 'changes requested',
  conflict: 'conflict',
}

export type PrWatchApplyDeps = {
  notify: typeof pushPrWatchNotice
}

export async function applyPrWatch(
  conversation: AgentConversation,
  resource: SessionResource,
  ci: SettledCi,
  deps: PrWatchApplyDeps = { notify: pushPrWatchNotice },
): Promise<{ wake: boolean; summary?: string }> {
  if (resource.provider !== 'github' || resource.kind === 'issue') return { wake: true }
  const health = resource.health ?? null
  const decision = decidePrWatch(resource.watch, {
    ciId: ci.id,
    health,
    root: !conversation.parentSessionId,
  })

  if (decision.next && !(await claimPrWatch(conversation, resource, ci.id, decision.next)))
    return { wake: false }
  if (decision.notify) {
    await deps
      .notify(conversation.userId, {
        teamId: conversation.teamId ?? '',
        sessionId: conversation.sessionId,
        resourceKey: resource.key,
        title: resource.title,
        status: decision.notify,
        count: MAX_AUTO_FIXES,
      })
      .catch((error: unknown) => {
        logEvent('warn', 'pr_watch.notify_failed', { error: String(error) })
      })
  }
  if (!decision.wake || !health) return { wake: decision.wake }
  const attempt = decision.next?.attempts ?? 0

  return {
    wake: true,
    summary: `Review watch: automatic fix attempt ${String(attempt)}/${String(MAX_AUTO_FIXES)} (${HEALTH_WORDS[health]}).`,
  }
}

/** The settled CI a wake carries with the watch's note added, or null when the watch holds it back. */
export async function watchedCi(
  conversation: AgentConversation,
  resource: SessionResource,
  ci: SettledCi,
  deps?: PrWatchApplyDeps,
): Promise<SettledCi | null> {
  const watch = await applyPrWatch(conversation, resource, ci, deps)

  if (!watch.wake) return null

  if (!watch.summary) return ci
  const guidance = ciGuidance(ci.summary)

  return { ...ci, summary: [ci.summary, watch.summary, guidance].filter(Boolean).join('\n') }
}

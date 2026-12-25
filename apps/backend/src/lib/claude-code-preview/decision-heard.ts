// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The call that waits for an answer deletes its request once it has read it. The turn that call
// parked may live in this process too, and hears the answer here first, so it never misses it.
import { AsyncResource } from 'node:async_hooks'

import { logEvent } from '@/lib/observability'

import type { PreviewDecision, PreviewWait } from './decision-waiter'

type Listener = (wait: PreviewWait, decision: PreviewDecision) => void | Promise<void>
const listeners = new Map<string, Set<Listener>>()

/** Listeners run before this returns. One that fails never costs the call its answer. */
export function announceDecision(wait: PreviewWait, decision: PreviewDecision): void {
  for (const listener of listeners.get(wait.sessionId) ?? [])
    void (async () => listener(wait, decision))().catch((error: unknown) => {
      logEvent('warn', 'agent.preview_decision.listener_failed', {
        session_id: wait.sessionId,
        error_message: error instanceof Error ? error.message : String(error),
      })
    })
}

/** The listener keeps the context it registers from: the call that answers has its own request's. */
export function onDecisionHeard(sessionId: string, listener: Listener): () => void {
  const heard = listeners.get(sessionId) ?? new Set()
  const bound = AsyncResource.bind(listener)

  listeners.set(sessionId, heard.add(bound))

  return () => {
    heard.delete(bound)
    if (heard.size === 0 && listeners.get(sessionId) === heard) listeners.delete(sessionId)
  }
}

/** How many turns listen for a conversation's answers, for tests. */
export function decisionListenerCount(sessionId: string): number {
  return listeners.get(sessionId)?.size ?? 0
}

import { pushSignals } from './signals'

import type { Reply } from './signals'
import type { PushDevice } from '@/lib/push/devices'
import type { TurnNotifierDeps } from '@/lib/push/notify'
import type { PushConversation } from '@/lib/push/notification-identity'

type Scope = Pick<
  TurnNotifierDeps,
  'conversation' | 'canRead' | 'mayRing' | 'onCard' | 'schedule' | 'now'
>
type Outcome = 'immediate' | 'send' | 'read' | 'ineligible' | 'unknown'
type Sample = {
  window_ms: number
  outcome: Outcome
  eligible: number
  avoidable: number
  projected_delay_ms: number
  confirmed_read_ms?: number
}
export type Trial = {
  member: (userId: string, teamId: string) => Promise<unknown>
  report: (sample: Sample) => void
  signals?: typeof pushSignals
}

export function directReply(
  reply: Reply | void,
  conversation: PushConversation | null,
  userId: string,
  teamId: string | undefined,
  sessionId: string,
): reply is Reply {
  return Boolean(
    reply &&
    Number.isSafeInteger(reply.seq) &&
    reply.seq > 0 &&
    reply.userId === userId &&
    reply.teamId === teamId &&
    reply.sessionId === sessionId &&
    conversation?.userId === userId &&
    conversation.teamId === teamId &&
    conversation.sessionId === sessionId &&
    conversation.kind !== 'channel' &&
    !conversation.archivedAt,
  )
}

// Recheck only original ringing destinations. Never call admit or a sender here.
async function evaluate(
  deps: Scope,
  trial: Trial,
  reply: Reply,
  targets: PushDevice[],
  reachable: (id: string) => Promise<PushDevice[]>,
  confirmed: boolean,
): Promise<Outcome> {
  const { userId, teamId, sessionId, seq } = reply
  const current = await deps.conversation(sessionId)

  if (
    !current ||
    !directReply(reply, current, userId, teamId, sessionId) ||
    !current.watcherIds?.includes(userId) ||
    !(await trial.member(userId, teamId)) ||
    !(await deps.canRead(current, userId)) ||
    (await deps.mayRing?.(userId, 'finished')) === false
  )
    return 'ineligible'

  const devices = await reachable(userId)
  const card = await deps.onCard?.(userId, sessionId)

  if (
    !devices.some(
      (d) =>
        d.userId === userId &&
        d.notifyOnCompletion !== false &&
        !(d.platform === 'ios' && card?.has(d.deviceId)) &&
        targets.some(
          (t) => t.deviceId === d.deviceId && t.token === d.token && t.platform === d.platform,
        ),
    )
  )
    return 'ineligible'

  const { activitySeq, readSeq } = current

  if (!activitySeq || !Number.isSafeInteger(activitySeq) || activitySeq < seq) return 'unknown'

  return confirmed &&
    readSeq !== undefined &&
    Number.isSafeInteger(readSeq) &&
    readSeq >= seq &&
    readSeq <= activitySeq
    ? 'read'
    : 'send'
}

/** One observation per admitted audible account alert, including the no-focus baseline. */
export function observeReply(
  deps: Scope,
  trial: Trial,
  reply: Reply,
  targets: PushDevice[],
  reachable: (id: string) => Promise<PushDevice[]>,
) {
  const signals = trial.signals ?? pushSignals
  const start = deps.now()
  const active = signals.active(reply)

  for (const windowMs of [15_000, 30_000, 45_000]) {
    const report = (outcome: Outcome, at?: number) => {
      try {
        trial.report({
          window_ms: windowMs,
          outcome,
          eligible: 1,
          avoidable: Number(outcome === 'read'),
          projected_delay_ms: outcome === 'send' || outcome === 'unknown' ? windowMs : 0,
          ...(at === undefined ? {} : { confirmed_read_ms: Math.max(0, at - start) }),
        })
      } catch {
        // Losing an observation must never affect delivery.
      }
    }

    if (!active) {
      queueMicrotask(() => report('immediate'))
      continue
    }
    deps.schedule(() => {
      const read = signals.readAt(reply)
      const at = read !== undefined && read <= start + windowMs ? read : undefined

      void evaluate(deps, trial, reply, targets, reachable, at !== undefined)
        .catch(() => 'unknown' as const)
        .then((outcome) => report(outcome, at))
    }, windowMs)
  }
}

import { createHash } from 'node:crypto'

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
  covered: number
  avoidable: number
  projected_delay_ms: number
  confirmed_read_ms?: number
}
export type Trial = {
  member: (userId: string, teamId: string) => Promise<unknown>
  admitted?: () => void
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

const destination = ({ deviceId, token, platform }: PushDevice) =>
  createHash('sha256')
    .update(JSON.stringify([deviceId, token, platform]))
    .digest('hex')

async function evaluate(
  deps: Scope,
  trial: Trial,
  reply: Reply,
  targets: Set<string>,
  reachable: (id: string) => Promise<PushDevice[]>,
  receipt: number | undefined | null,
  deadline: number,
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
        targets.has(destination(d)),
    )
  )
    return 'ineligible'

  const { activitySeq, readSeq } = current

  if (
    !activitySeq ||
    !Number.isSafeInteger(activitySeq) ||
    activitySeq < seq ||
    readSeq === undefined ||
    !Number.isSafeInteger(readSeq) ||
    readSeq < 0 ||
    readSeq > activitySeq ||
    receipt === null
  )
    return 'unknown'
  if (receipt === undefined) return readSeq >= seq ? 'unknown' : 'send'
  if (receipt > deadline) return 'send'

  return readSeq >= seq ? 'read' : 'unknown'
}

/** One observation per admitted audible account alert, including the no-focus baseline. */
export async function observeReply(
  deps: Scope,
  trial: Trial,
  reply: Reply,
  devices: PushDevice[],
  reachable: (id: string) => Promise<PushDevice[]>,
) {
  const signals = trial.signals ?? pushSignals

  trial.admitted?.()
  const targets = new Set(devices.map(destination))
  const start = await signals.start(reply)

  for (const windowMs of [15_000, 30_000, 45_000]) {
    const report = (outcome: Outcome, at?: number) => {
      try {
        trial.report({
          window_ms: windowMs,
          outcome,
          eligible: 1,
          covered: Number(outcome === 'send' || outcome === 'read'),
          avoidable: Number(outcome === 'read'),
          projected_delay_ms:
            start?.active && (outcome === 'send' || outcome === 'unknown') ? windowMs : 0,
          ...(outcome === 'read' && at !== undefined && start
            ? { confirmed_read_ms: Math.max(0, at - start.at) }
            : {}),
        })
      } catch {
        // Losing an observation must never affect delivery.
      }
    }

    if (!start?.active) {
      report(start ? 'immediate' : 'unknown')
      continue
    }
    deps.schedule(() => {
      void (async () => {
        const at = await signals.readAt(reply)
        const outcome = await evaluate(
          deps,
          trial,
          reply,
          targets,
          reachable,
          at,
          start.at + windowMs,
        )

        report(outcome, at ?? undefined)
      })().catch(() => report('unknown'))
    }, windowMs)
  }
}

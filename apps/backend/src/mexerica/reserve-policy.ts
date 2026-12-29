import { AppError } from '@/lib/errors'

import type { BotRuntime } from '@/lib/agent/bot-presence'
import type { TriggerActor } from '@/lib/agent/trigger-access'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { RuntimeQuota } from '@/lib/claude-code-preview/runtime-quota-shape'

export type Reserve = { hours: number; percent: number }
export type Waiting = {
  slot: Date
  until: Date
  deadline: Date
  account: string
  runtime: string
  revision: number
  fireId: string
  cronJob?: true
  claim?: string
  retryAt?: Date
}
export type ReservedFire = Pick<Waiting, 'account' | 'runtime' | 'revision'> & { deadline: string }
export type ReserveOutcome = { status: 'cancelled' | 'failed'; slot: Date }

export function readReserve(input: unknown, actor: TriggerActor) {
  if (typeof actor !== 'string' && (actor.agentCaller || actor.sessionId))
    throw new AppError(403, 'forbidden', 'Only the owner can set a reserve')
  if (input === null) return null
  const { hours, percent } = (input ?? {}) as Partial<Reserve>

  if (!hours || !percent || ![1, 3, 6].includes(hours) || ![5, 10, 20].includes(percent))
    throw new AppError(400, 'invalid_request', 'Invalid reserve')

  return { hours, percent }
}

export function reserveView(trigger: AgentTrigger, owner: boolean) {
  if (!owner || trigger.triggerType !== 'cron' || !trigger.targetSessionId || trigger.personalReads)
    return {}
  if (trigger.itemJobs || trigger.precheck || trigger.scheduledGate?.kind === 'exec') return {}
  const held = trigger.reserveWait

  return {
    reserve: trigger.reserve ?? null,
    ...(trigger.reserveOutcome ? { reserveOutcome: trigger.reserveOutcome } : {}),
    ...(held && held.revision === (trigger.configRevision ?? 0) && trigger.enabled
      ? { reserveUntil: held.until }
      : {}),
  }
}

export function resetFor(quota: RuntimeQuota, percent: number, now: Date) {
  if (
    !quota.available ||
    quota.onCredits ||
    quota.provider === 'antigravity' ||
    !quota.windows.length ||
    !Number.isFinite(Date.parse(quota.fetchedAt)) ||
    quota.windows.some((w) => !Number.isFinite(w.usedPercent)) ||
    Math.abs(Date.parse(quota.fetchedAt) - now.getTime()) > 300000
  )
    return null
  const times = quota.windows
    .filter((w) => w.usedPercent >= 100 - percent)
    .map((w) => Date.parse(w.resetsAt ?? ''))

  if (times.some((t) => !Number.isFinite(t) || t <= now.getTime())) return null

  return times.length ? new Date(Math.max(...times)) : 'ready'
}

/** Only a dated reading from the same local account can justify a balance wait. */
export function runtimeReserve(source: BotRuntime | null | undefined, percent: number, now: Date) {
  const instance = source?.instance
  const quota = source?.quota
  const local = instance?.local

  if (!instance || !quota || !local?.online || local.signedIn === false) return
  if (!local.usageAt || quota.fetchedAt !== local.usageAt) return
  const account = quota.accountKey ?? local.accountKey

  if (!account || (local.accountKey && local.accountKey !== account)) return

  return { account, runtime: instance.id, reset: resetFor(quota, percent, now) } as const
}

export function canResume(
  held: Waiting,
  now: Date,
  current: {
    account: string
    runtime: string
    revision: number
    reset: ReturnType<typeof resetFor>
  },
) {
  return (
    current.reset === 'ready' &&
    held.until <= now &&
    held.deadline > now &&
    held.runtime === current.runtime &&
    held.account === current.account &&
    held.revision === current.revision
  )
}

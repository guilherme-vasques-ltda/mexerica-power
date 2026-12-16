// Which OpenRouter readings the quota route may show, and to whom (MEP-794). A computer reads
// its owner's own OpenRouter keys and reports what they have left with its presence; only that
// owner sees it, on the live quota route only: never a shared computer's teammate, never a Box's
// gifted key (runtime-quota-credit), never the history, never the runtime list.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { openRouterReadingFor } from '@/lib/agent/devices/local-runtime/usage-schema'
import { ENGINE } from '@/mexerica/engine/report'

import { normalizeOpenRouterUsage, openRouterResetAt } from './runtime-quota-openrouter'
import { unavailable } from './runtime-quota-shape'

import type { RuntimeInstance } from './runtime-instances'
import type { RuntimeQuota } from './runtime-quota-shape'
import type { LocalRuntimePresence } from '@/lib/agent/devices/local-runtime/presence'
import type { OpenRouterReading } from '@/lib/agent/devices/local-runtime/usage-schema'

export type OpenRouterSourceReading = Pick<OpenRouterReading, 'fetchedAt' | 'data' | 'error'>

export type OpenRouterSourceDeps = {
  getPresence: (userId: string, deviceId: string) => Promise<LocalRuntimePresence | null>
  now: () => number
}

const defaultDeps: OpenRouterSourceDeps = {
  getPresence: (userId, deviceId) => runtimePresenceStore().get(userId, deviceId),
  now: Date.now,
}

/** A computer reads every few minutes; older than this, it has stopped and the figure is not shown. */
export const OPENROUTER_READING_MAX_AGE_MS = 5 * 60_000
/** A computer's clock running a little ahead of ours is not a reason to drop its reading. */
const CLOCK_SKEW_MS = 60_000

/** The computer and agent this instance names, when it is the viewer's own OpenCode or Engine. */
function ownAgent(instance: RuntimeInstance, userId: string) {
  const { local } = instance
  const ref = parseLocalRuntimeId(instance.id)

  if (
    instance.kind !== 'local' ||
    !local ||
    !ref ||
    (instance.provider !== 'opencode' && instance.provider !== ENGINE) ||
    !local.online ||
    local.box ||
    local.shared ||
    local.ownerUserId !== userId ||
    ref.userId !== userId ||
    ref.deviceId !== local.deviceId ||
    ref.provider !== instance.provider ||
    ref.instanceId !== local.instanceId
  )
    return null

  return ref
}

/**
 * The OpenRouter reading of each of the viewer's own OpenCode and Engine agents, by runtime
 * id. Each computer's presence is read once; an offline computer has none, and nothing here
 * ever asks OpenRouter.
 */
export async function openRouterReadings(
  userId: string,
  instances: RuntimeInstance[],
  deps: OpenRouterSourceDeps = defaultDeps,
): Promise<Map<string, OpenRouterSourceReading>> {
  const readings = new Map<string, OpenRouterSourceReading>()
  const byDevice = new Map<string, { deviceId: string; agents: RuntimeInstance[] }>()

  for (const instance of instances) {
    const ref = ownAgent(instance, userId)

    if (!ref) continue
    const group = byDevice.get(ref.deviceId) ?? { deviceId: ref.deviceId, agents: [] }

    group.agents.push(instance)
    byDevice.set(ref.deviceId, group)
  }
  const now = deps.now()

  await Promise.all(
    [...byDevice.values()].map(async ({ deviceId, agents }) => {
      const presence = await deps.getPresence(userId, deviceId).catch(() => null)
      const report = presence?.status?.openRouterQuota

      if (!report) return
      for (const instance of agents) {
        const reading = openRouterReadingFor(report, instance.provider, instance.local?.instanceId)

        if (!reading) continue
        const at = Date.parse(reading.fetchedAt)
        const fresh = Number.isFinite(at) && at <= now + CLOCK_SKEW_MS

        if (!fresh || now - at > OPENROUTER_READING_MAX_AGE_MS) continue
        const fetchedAt = new Date(at).toISOString()

        readings.set(instance.id, {
          fetchedAt,
          ...(reading.data ? { data: currentData(reading.data, fetchedAt, now) } : {}),
          ...(reading.error ? { error: reading.error } : {}),
        })
      }
    }),
  )

  return readings
}

/** A reading can still be fresh as its provider's UTC spending period rolls over. */
function currentData(data: NonNullable<OpenRouterReading['data']>, fetchedAt: string, now: number) {
  const live = { ...data }
  const budgetReset = openRouterResetAt(data.limit_reset, fetchedAt)
  const freeReset = openRouterResetAt('daily', fetchedAt)

  if (budgetReset && Date.parse(budgetReset) <= now) delete live.limit
  if (freeReset && Date.parse(freeReset) <= now) delete live.free_model_daily_requests

  return live
}

/** Fixed words for each failure; OpenRouter's own text never reaches the page. "Sign in
 *  required" is left out on purpose: it would offer a CLI sign-in that an API key has no use for. */
const READ_FAILURE: Record<NonNullable<OpenRouterReading['error']>, string> = {
  unauthorized: 'OpenRouter key unavailable',
  forbidden: 'OpenRouter access denied',
  rate_limited: 'OpenRouter usage temporarily unavailable',
  timeout: 'OpenRouter usage request timed out',
  network: 'OpenRouter usage temporarily unavailable',
  invalid_response: 'Unrecognized usage response',
  unavailable: 'OpenRouter usage temporarily unavailable',
}

/** The runtime's quota as its OpenRouter key reads, at the instant its computer read it. */
export function openRouterSourceQuota(
  instance: RuntimeInstance,
  reading: OpenRouterSourceReading,
): RuntimeQuota {
  if (reading.error)
    return {
      ...unavailable(instance, reading.fetchedAt, READ_FAILURE[reading.error]),
      source: 'openrouter',
    }

  return normalizeOpenRouterUsage(instance, { data: reading.data }, reading.fetchedAt)
}

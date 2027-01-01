// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Whether an agent's turns are paid by the account's plan, with no charge per use.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { reportedLocalAgent } from '@/lib/claude-code-preview/local-runtime-catalog'
import { fetchRuntimeQuota } from '@/lib/claude-code-preview/runtime-quota'

import type { LocalAgentStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'
import type { RuntimeQuota } from '@/lib/claude-code-preview/runtime-quota-shape'

/** Agents whose computer tells a key apart from an account by itself. */
const TELLS_KEYS = new Set(['claude-code', 'codex'])
/** Agents that answer plan windows only for the account that pays for their turns. */
const PLAN_WINDOWS = new Set(['grok', 'antigravity', 'cursor'])

/** A key charges per use, and so do the credits an account falls back to once its plan runs out. */
export function paidByPlan(
  provider: string,
  cli: Pick<LocalAgentStatus['cli'], 'loggedIn' | 'apiKey'>,
  quota: Pick<RuntimeQuota, 'available' | 'windows' | 'onCredits'>,
): boolean {
  if (cli.loggedIn !== true || cli.apiKey) return false
  if (quota.onCredits && quota.windows.some((window) => window.usedPercent >= 100)) return false

  return (
    TELLS_KEYS.has(provider) ||
    (PLAN_WINDOWS.has(provider) && quota.available && quota.windows.length > 0)
  )
}

/** Undefined when the computer is not reporting now: nothing is known, so nothing is assumed. */
export async function accountPlan(runtimeId: string | undefined): Promise<boolean | undefined> {
  const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined

  if (!runtimeId || !ref) return undefined
  const presence = await runtimePresenceStore().get(ref.userId, ref.deviceId)
  const agent = reportedLocalAgent(presence?.status, ref)

  // A person's own model provider is reported as a sign-in too; only an account sends its usage.
  if (!agent || (agent.usage === undefined && !agent.cli.apiKey)) return undefined
  const quota = await fetchRuntimeQuota(
    {
      id: runtimeId,
      provider: ref.provider,
      label: '',
      status: 'active',
      kind: 'local',
      createdAt: '',
      local: { usage: agent.usage, usageAt: agent.usageAt },
    } as RuntimeInstance,
    {},
  )

  return paidByPlan(ref.provider, agent.cli, quota)
}

/** The turn with whether its account's plan paid it, when its computer says so now. */
export async function withAccountPlan<T extends { runtimeId?: string }>(
  turn: T,
): Promise<T & { accountPlan?: boolean }> {
  if (!turn.runtimeId) return turn

  return { ...turn, accountPlan: await accountPlan(turn.runtimeId).catch(() => undefined) }
}

import { randomUUID } from 'node:crypto'

import { digestOf } from '../../canonical-json'

import { work, workIndexes } from './work'

import type { ApprovalBinding } from './work'

export const APPROVAL_TTL_MS = 10 * 60_000

export const argsHash = (args: unknown) => digestOf(args)

const bindingFilter = (binding: ApprovalBinding) =>
  Object.fromEntries(Object.entries(binding).map(([k, v]) => [`binding.${k}`, v]))

/**
 * Single-use approvals. A grant is bound to the holder, team, instance, Bot, account, tool, the
 * hash of the exact arguments and the approved declaration; only a call matching all of it consumes it.
 */
export function createApprovals(now: () => number = Date.now) {
  async function grant(binding: ApprovalBinding, ttlMs = APPROVAL_TTL_MS): Promise<void> {
    await workIndexes()
    await work().insertOne({
      _id: `approval\u0000${randomUUID()}`,
      kind: 'approval',
      teamId: binding.teamId,
      pluginId: binding.pluginId,
      instanceId: binding.instanceId,
      binding,
      expiresAt: new Date(now() + ttlMs),
    })
  }

  /** True once per grant: an expired, edited, other-Bot or already used approval finds nothing. */
  async function consume(binding: ApprovalBinding): Promise<boolean> {
    await workIndexes()
    const taken = await work().findOneAndDelete({
      kind: 'approval',
      ...bindingFilter(binding),
      expiresAt: { $gt: new Date(now()) },
    })

    return Boolean(taken)
  }

  /** An edit, a switch-off or a revocation of the instance drops every approval still waiting. */
  async function invalidateInstance(key: {
    teamId: string
    pluginId: string
    instanceId: string
  }): Promise<number> {
    await workIndexes()
    const { deletedCount } = await work().deleteMany({
      kind: 'approval',
      teamId: key.teamId,
      pluginId: key.pluginId,
      instanceId: key.instanceId,
    })

    return deletedCount
  }

  return { grant, consume, invalidateInstance }
}

export type Approvals = ReturnType<typeof createApprovals>

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { resolveTriggerCredentialMode } from '@/lib/agent/trigger-credential-access'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import {
  emptyRoutineCredentials,
  internalRoutineAccount,
  pendingReconnect,
  reconnectFence,
  routineConnection,
} from './state'

import type { AgentConversation } from '@/lib/agent/db'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { BergaScope } from '../berga/dispatch-store'
import type { BergaAttentionItem } from '../berga/attention'
import type { RoutineReconnect } from './state'

type Choice = NonNullable<RoutineReconnect['choice']>
const DISPATCH_LEASE_MS = 60_000
const DISPATCH_WINDOW_MS = 15 * 60_000

export const recoveryDeps = {
  fire: async (...args: Parameters<typeof import('@/lib/agent/trigger-executor').fireTrigger>) => {
    const { fireTrigger } = await import('@/lib/agent/trigger-executor')

    return fireTrigger(...args)
  },
}

/** Check the live destination and also honor any narrower scope saved with the schedule. */
function internalRoutine(trigger: AgentTrigger, target: AgentConversation) {
  return (
    internalRoutineAccount(target) &&
    !(
      'packageConnections' in trigger &&
      Array.isArray(trigger.packageConnections) &&
      trigger.packageConnections.length > 0
    ) &&
    (resolveTriggerCredentialMode(trigger) === 'all' ||
      emptyRoutineCredentials(trigger.executionCredentialAccess))
  )
}

async function stateOf(trigger: AgentTrigger, target: AgentConversation, hold: RoutineReconnect) {
  const local = await routineConnection(target, hold.runtimeId)

  if (!local) return undefined
  if (local.signedIn === false) return 'waiting' as const

  return local.signedIn === true &&
    hold.accountKey &&
    local.accountKey === hold.accountKey &&
    internalRoutine(trigger, target)
    ? ('ready' as const)
    : ('check' as const)
}

export async function waitingRoutineReconnects(scope: BergaScope): Promise<BergaAttentionItem[]> {
  if (!config.mexericaGateReads.routineReconnect) return []
  const rows = await agentTriggers()
    .find({
      ...scope,
      enabled: true,
      'routineReconnect.id': { $exists: true },
      'routineReconnect.choice': { $exists: false },
      $expr: {
        $and: [
          { $eq: ['$routineReconnect.revision', { $ifNull: ['$configRevision', 0] }] },
          { $lt: ['$routineConnection.at', '$routineReconnect.at'] },
          { $lt: ['$lastRunAt', '$routineReconnect.at'] },
        ],
      },
    })
    .sort({ 'routineReconnect.at': -1 })
    .limit(50)
    .toArray()
  const items = await Promise.all(
    rows.map(async (trigger): Promise<BergaAttentionItem | undefined> => {
      if (!trigger.targetSessionId) return
      const target = await getConversationBySessionId(trigger.targetSessionId)
      const hold = target && pendingReconnect(trigger, target)

      if (!target || !hold || !trigger._id) return
      const routineReconnect = await stateOf(trigger, target, hold)

      if (!routineReconnect) return

      return {
        key: `routine-reconnect:${hold.id}`,
        kind: 'routine_reconnect',
        title: trigger.name,
        at: hold.at.toISOString(),
        sessionId: target.sessionId,
        routineId: trigger._id.toHexString(),
        recoveryId: hold.id,
        routineReconnect,
      }
    }),
  )

  return items.filter((item) => item !== undefined)
}

const gone = () =>
  new AppError(409, 'routine_reconnect_closed', 'This routine decision is no longer available.')

/** Save the answer and its pending dispatch together, before touching the turn queue. */
export async function decideRoutineReconnect(
  scope: BergaScope,
  triggerId: string,
  recoveryId: string,
  choice: Choice,
): Promise<{ accepted: boolean }> {
  if (!config.mexericaGateReads.routineReconnect || !ObjectId.isValid(triggerId)) throw gone()
  const triggers = agentTriggers()
  const trigger = await triggers.findOne({ _id: new ObjectId(triggerId), ...scope })

  if (!trigger?.targetSessionId) throw gone()
  const target = await getConversationBySessionId(trigger.targetSessionId)
  const hold = target && pendingReconnect(trigger, target)

  if (!target || !hold || hold.id !== recoveryId) throw gone()
  if (hold.choice) return { accepted: hold.choice === choice }
  const state = await stateOf(trigger, target, hold)

  if (!state || state === 'waiting' || (choice === 'run' && state !== 'ready')) throw gone()
  const now = new Date()
  const claimed = await triggers.findOneAndUpdate(
    { ...reconnectFence(trigger, hold), 'routineReconnect.choice': { $exists: false } },
    {
      $set: {
        'routineReconnect.choice': choice,
        ...(choice === 'run'
          ? {
              'routineReconnect.dispatchAfter': now,
              'routineReconnect.dispatchUntil': new Date(now.getTime() + DISPATCH_WINDOW_MS),
            }
          : {}),
      },
    },
    { returnDocument: 'after' },
  )

  if (!claimed) return { accepted: false }

  if (choice === 'run') await dispatchRoutineRecovery(claimed).catch(logDispatchError)

  return { accepted: true }
}

function logDispatchError(error: unknown) {
  logError('agent.trigger.reconnect_run_failed', error)
}

const dispatchIdentity = (trigger: AgentTrigger, hold: RoutineReconnect) => ({
  _id: trigger._id,
  'routineReconnect.id': hold.id,
  'routineReconnect.choice': 'run' as const,
  'routineReconnect.started': { $exists: false },
})

async function closeDispatch(trigger: AgentTrigger, hold: RoutineReconnect) {
  await agentTriggers().updateOne(dispatchIdentity(trigger, hold), {
    $unset: { 'routineReconnect.dispatchAfter': '' },
  })
}

async function dispatchRoutineRecovery(trigger: AgentTrigger) {
  const hold = trigger.routineReconnect

  if (!hold?.dispatchAfter || !hold.dispatchUntil || hold.started) return
  const target =
    trigger.targetSessionId && (await getConversationBySessionId(trigger.targetSessionId))
  const now = Date.now()

  if (
    !target ||
    !pendingReconnect(trigger, target) ||
    hold.dispatchUntil.getTime() <= now ||
    (await stateOf(trigger, target, hold)) !== 'ready'
  ) {
    await closeDispatch(trigger, hold)

    return
  }
  const leased = await agentTriggers().findOneAndUpdate(
    {
      ...reconnectFence(trigger, hold),
      ...dispatchIdentity(trigger, hold),
      'routineReconnect.dispatchAfter': { $lte: new Date(now) },
      'routineReconnect.dispatchUntil': { $gt: new Date() },
    },
    { $set: { 'routineReconnect.dispatchAfter': new Date(now + DISPATCH_LEASE_MS) } },
    { returnDocument: 'after' },
  )

  if (!leased) return
  const { run } = await recoveryDeps.fire(leased, undefined, {
    runKind: 'manual',
    fireId: `routine-reconnect:${hold.id}`,
    routineRecovery: hold.id,
  })

  void run.catch(logDispatchError)
}

export async function sweepRoutineReconnects() {
  if (!config.mexericaGateReads.routineReconnect) return
  const due = await agentTriggers()
    .find({ 'routineReconnect.dispatchAfter': { $lte: new Date() } })
    .sort({ 'routineReconnect.dispatchAfter': 1 })
    .limit(25)
    .toArray()

  for (const trigger of due) await dispatchRoutineRecovery(trigger).catch(logDispatchError)
}

export function startRoutineReconnectSweep() {
  let sweeping = false
  const sweep = async () => {
    if (sweeping) return
    sweeping = true
    try {
      await sweepRoutineReconnects()
    } catch (error) {
      logError('agent.trigger.reconnect_sweep_failed', error)
    } finally {
      sweeping = false
    }
  }

  void sweep()
  const timer = setInterval(() => void sweep(), DISPATCH_LEASE_MS)

  timer.unref()

  return () => clearInterval(timer)
}

/** A recovery parked behind another turn must still be safe when it reaches the front. */
export async function admitRoutineRecovery(
  triggerId: string,
  target: AgentConversation,
  recoveryId: string,
) {
  const triggers = agentTriggers()
  const trigger = await triggers.findOne({
    _id: new ObjectId(triggerId),
    targetSessionId: target.sessionId,
  })
  const current = await getConversationBySessionId(target.sessionId)
  const hold = trigger && current && pendingReconnect(trigger, current)

  if (!trigger || !current || !hold?.accountKey || hold.id !== recoveryId || hold.choice !== 'run')
    return
  if (!hold.dispatchAfter || !hold.dispatchUntil || hold.started) return
  if (
    hold.dispatchUntil.getTime() <= Date.now() ||
    (await stateOf(trigger, current, hold)) !== 'ready'
  ) {
    await closeDispatch(trigger, hold)

    return
  }
  const { modifiedCount } = await triggers.updateOne(
    {
      ...reconnectFence(trigger, hold),
      ...dispatchIdentity(trigger, hold),
      'routineReconnect.dispatchAfter': { $exists: true },
      'routineReconnect.dispatchUntil': { $gt: new Date() },
    },
    {
      $set: { 'routineReconnect.started': true },
      $unset: { 'routineReconnect.dispatchAfter': '' },
    },
  )

  return modifiedCount === 1
    ? { runtimeId: hold.runtimeId, accountKey: hold.accountKey }
    : undefined
}

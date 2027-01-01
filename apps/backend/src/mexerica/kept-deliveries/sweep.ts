// Delivers what a server that died had accepted and not delivered (MEP-1716).
import { config } from '@/config'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { combineDeliveries } from '@/lib/agent/trigger-held-claim'
import { logError, logEvent } from '@/lib/observability'

import { whereDelivery } from '../webhook-inbound/take-delivery'

import { KEPT_MS } from './entry'
import { delivering, fireKept, forgetKept } from './keep'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { KeptDelivery } from './entry'

const SWEEP_MS = 5_000
const PAGE = 50
const MAX_TRIES = 3

const later = () => new Date(Date.now() + KEPT_MS)

/** One server at a time: the entry is taken only while it is still due. */
async function take(trigger: AgentTrigger, { fireId }: KeptDelivery, now: Date): Promise<boolean> {
  const taken = await agentTriggers().updateOne(
    { _id: trigger._id, keptDeliveries: { $elemMatch: { fireId, nextAt: { $lte: now } } } },
    { $set: { 'keptDeliveries.$.nextAt': later() }, $inc: { 'keptDeliveries.$.tries': 1 } },
  )

  return taken.modifiedCount === 1
}

async function deliver(trigger: AgentTrigger, kept: KeptDelivery): Promise<void> {
  const triggerId = String(trigger._id)
  const found = trigger.enabled ? await whereDelivery(trigger, kept.fireId) : 'accepted'

  // A queue that cannot be read now may hold it.
  if (found === 'unknown') return
  if (found === 'accepted' || kept.tries >= MAX_TRIES) {
    if (found !== 'accepted') logEvent('error', 'webhook.kept_lost', { trigger_id: triggerId })
    await forgetKept(trigger._id!, kept.fireId)

    return
  }
  logEvent('warn', 'webhook.kept_delivered', { trigger_id: triggerId })
  const { run } = await fireKept(trigger, combineDeliveries(kept.deliveries), kept.fireId)

  void run.catch((error: unknown) => {
    logError('webhook.trigger_execution_failed', error, { trigger_id: triggerId })
  })
}

export async function sweepKeptDeliveries(): Promise<void> {
  for (const { triggerId, fireId } of delivering.values())
    await agentTriggers().updateOne(
      { _id: triggerId, 'keptDeliveries.fireId': fireId },
      { $set: { 'keptDeliveries.$.nextAt': later() } },
    )
  const now = new Date()
  const due = await agentTriggers()
    .find({ 'keptDeliveries.nextAt': { $lte: now } })
    .limit(PAGE)
    .toArray()

  for (const trigger of due)
    for (const kept of trigger.keptDeliveries ?? []) {
      if (kept.nextAt > now || delivering.has(kept.fireId)) continue
      if (!(await take(trigger, kept, now))) continue
      await deliver(trigger, kept).catch((error: unknown) => {
        logError('webhook.trigger_execution_failed', error, { trigger_id: String(trigger._id) })
      })
    }
}

let timer: ReturnType<typeof setInterval> | undefined

export async function startKeptDeliveriesSweep(): Promise<void> {
  if (!config.mexericaOwedWakes.enabled || timer) return
  await agentTriggers().createIndex({ 'keptDeliveries.nextAt': 1 }, { sparse: true })
  let busy = false

  timer = setInterval(() => {
    if (busy) return
    busy = true
    void sweepKeptDeliveries()
      .catch((error: unknown) => {
        logError('webhook.keep_failed', error)
      })
      .finally(() => {
        busy = false
      })
  }, SWEEP_MS)
  timer.unref()
}

export function stopKeptDeliveriesSweep(): void {
  clearInterval(timer)
  timer = undefined
}

import { pluginActivity } from './activity'
import { claimOnce } from './work'

import type { ActivityReason, ActivitySink } from './activity'
import type { Decision, AuthContext, Request } from './policy'
import type { InstanceKey, InstanceRow } from './store'
import type { PluginManifest } from '@mexerica/plugin-sdk'

export const EVENT_VERSION = 1
export const MAX_CHAIN_DEPTH = 3
export const MAX_LISTENERS = 256
const REF = /^[A-Za-z0-9_-]{1,64}$/

/** What travels: a name and an opaque reference the receiver resolves itself. No body, no content. */
export type PluginEvent = {
  v: number
  /** Unique per event; a repeat of the same id is dropped. */
  id: string
  teamId: string
  source: { pluginId: string; instanceId: string; generation: number }
  /** The person on whose behalf the source acts; the receiver is re-authorized for this holder. */
  holderId: string
  name: string
  ref: string
  /** 0 for an event nobody caused; one more for each event raised while handling another. */
  depth: number
}

export type Delivery = { name: string; ref: string; depth: number }
export type Subscriber = {
  key: InstanceKey
  generation: number
  name: string
  deliver: (delivery: Delivery) => Promise<void>
}

export type PublishResult =
  | { status: 'delivered'; delivered: number; refused: number }
  | { status: 'duplicate' }
  | { status: 'refused'; reason: ActivityReason }

export type EventsDeps = {
  manifest: (pluginId: string) => PluginManifest | undefined
  instance: (key: InstanceKey) => Promise<InstanceRow | undefined>
  decide: (auth: AuthContext, req: Request) => Promise<Decision>
  activity?: ActivitySink
  now?: () => number
}

const live = (row: InstanceRow | undefined, generation: number) =>
  !!row && row.desired === 'active' && row.effective === 'active' && row.generation === generation
const teamOf = (teamId: string, pluginId: string, instanceId: string): InstanceKey => ({
  teamId,
  pluginId,
  instanceId,
  subjectKind: 'team',
  subjectId: teamId,
})

/**
 * In-process delivery with the checks that matter across teams and instances: an event reaches only
 * subscribers of the same team and instance, and each is authorized again for the holder.
 */
export function createEvents(deps: EventsDeps) {
  const subscribers = new Set<Subscriber>()
  const sink = deps.activity ?? pluginActivity

  const audit = (
    event: Pick<PluginEvent, 'teamId' | 'source'>,
    outcome: 'ok' | 'denied',
    reason: ActivityReason,
  ) =>
    sink
      .record({
        teamId: event.teamId,
        pluginId: event.source.pluginId,
        instanceId: event.source.instanceId,
        operation: 'event',
        outcome,
        reason,
        revision: event.source.generation,
      })
      .catch(() => {})

  /** Returns the disposer; give it to the activation host so a switch-off removes the listener. */
  function subscribe(subscriber: Subscriber): () => void {
    if (subscribers.size >= MAX_LISTENERS) throw new RangeError('too many listeners')
    subscribers.add(subscriber)

    return () => {
      subscribers.delete(subscriber)
    }
  }

  const valid = (event: PluginEvent) =>
    event.v === EVENT_VERSION &&
    REF.test(event.id) &&
    REF.test(event.ref) &&
    event.name.length > 0 &&
    event.name.length <= 80 &&
    Number.isInteger(event.depth) &&
    event.depth >= 0

  async function receives(event: PluginEvent, sub: Subscriber): Promise<boolean> {
    const k = sub.key

    if (k.teamId !== event.teamId || k.instanceId !== event.source.instanceId) return false
    if (sub.name !== event.name) return false
    if (!deps.manifest(k.pluginId)?.events.subscribe.includes(event.name)) return false
    if (!live(await deps.instance(k), sub.generation)) return false
    const decision = await deps.decide(
      { teamId: k.teamId, userId: event.holderId },
      {
        pluginId: k.pluginId,
        instanceId: k.instanceId,
        action: { operation: 'read', resource: event.name },
      },
    )

    return decision.allow
  }

  async function publish(event: PluginEvent): Promise<PublishResult> {
    const refuse = async (reason: ActivityReason): Promise<PublishResult> => {
      await audit(event, 'denied', reason)

      return { status: 'refused', reason }
    }

    if (!valid(event)) return refuse('invalid_input')
    if (event.depth > MAX_CHAIN_DEPTH) return refuse('chain_limit')
    const { pluginId, instanceId, generation } = event.source

    if (!deps.manifest(pluginId)?.events.publish.includes(event.name)) return refuse('not_declared')
    if (!live(await deps.instance(teamOf(event.teamId, pluginId, instanceId)), generation))
      return refuse('stale_generation')
    const first = await claimOnce(
      teamOf(event.teamId, pluginId, instanceId),
      `event:${event.id}`,
      new Date((deps.now ?? Date.now)()),
    )

    if (!first) return { status: 'duplicate' }
    let delivered = 0
    let refused = 0

    for (const sub of [...subscribers].slice(0, MAX_LISTENERS)) {
      if (sub.name !== event.name) continue
      const ok = await receives(event, sub).catch(() => false)

      if (!ok) {
        refused++
        continue
      }
      try {
        await sub.deliver({ name: event.name, ref: event.ref, depth: event.depth + 1 })
        delivered++
      } catch {
        refused++
      }
    }
    await audit(event, 'ok', 'ok')

    return { status: 'delivered', delivered, refused }
  }

  return { subscribe, publish }
}

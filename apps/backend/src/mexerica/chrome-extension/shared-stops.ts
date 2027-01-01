// A pause or an end pressed on one server stops the work in the person's Chrome on every server, and
// one that starts later finds the pauses still in force (MEP-2656).
import { randomUUID } from 'node:crypto'

import type { SharedStore } from './shared-links'
import type { StopScope } from './stop-store'
import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'

export type StopKind = 'paused' | 'running' | 'ended'
export type StopPress = { kind: StopKind; scope: StopScope; id: string; turn: number }
type Kept = { conversationId: string; id: string; kind: StopKind; turn: number; until: number }

const CHANNEL = 'atlas:chrome:stop'
const ackChannel = (ack: string) => `atlas:chrome:stopped:${ack}`
const keptKey = (userId: string) => `atlas:chrome:stops:${userId}`
const field = ({ conversationId }: StopScope, id: string) => JSON.stringify([conversationId, id])

export function createSharedStops({
  bus,
  store,
  apply,
  leaseMs,
  waitMs,
  now = Date.now,
}: {
  bus: Pick<TunnelBus, 'publish' | 'subscribe'>
  store: SharedStore
  /** Applies the press to the work on this server; true once none of it is still going on. */
  apply: (press: StopPress) => Promise<boolean>
  /** How long a pause lasts without being renewed, and an end is worth remembering. */
  leaseMs: number
  waitMs: number
  now?: () => number
}) {
  const kept = async (userId: string) =>
    Object.values(await store.fields(keptKey(userId)))
      .map((raw) => JSON.parse(raw) as Kept)
      .filter(({ until }) => until > now())
  let listening: Promise<() => void> | undefined

  const hear = () =>
    bus.subscribe(CHANNEL, (raw) => {
      const { ack, ...press } = JSON.parse(raw) as StopPress & { ack: string }

      void apply(press)
        .catch(() => false)
        .then((done) => bus.publish(ackChannel(ack), done ? '1' : '0'))
        .catch(() => {})
    })
  const listen = () => {
    listening ??= hear().catch((error: unknown) => {
      listening = undefined
      throw error
    })

    return listening
  }

  return {
    listen,

    /** True once no server has work of it going on; false when one could not tell in time. */
    async press({ kind, scope, id, turn }: StopPress): Promise<boolean> {
      await listen()
      const before = (await kept(scope.userId)).find(
        (stop) => stop.id === id && stop.conversationId === scope.conversationId,
      )

      if (kind === 'running') await store.deleteField(keptKey(scope.userId), field(scope, id))
      else {
        const stop: Kept = {
          conversationId: scope.conversationId,
          id,
          kind,
          turn: Math.max(turn, before?.turn ?? 0),
          until: now() + leaseMs,
        }

        await store.setField(
          keptKey(scope.userId),
          field(scope, id),
          JSON.stringify(stop),
          2 * leaseMs,
        )
      }
      const ack = randomUUID()
      const answers: boolean[] = []
      let expected = Infinity
      const { promise, resolve } = Promise.withResolvers<boolean>()
      const settle = () => {
        if (answers.length >= expected) resolve(answers.every(Boolean))
      }
      const leave = await bus.subscribe(ackChannel(ack), (raw) => {
        answers.push(raw === '1')
        settle()
      })
      const timer = setTimeout(() => resolve(false), waitMs)

      try {
        expected = await bus.publish(CHANNEL, JSON.stringify({ kind, scope, id, turn, ack }))
        settle()

        return await promise
      } finally {
        clearTimeout(timer)
        leave()
      }
    },

    /** The pause or end of this session of the app still in force, wherever it was pressed. */
    async stateOf(scope: StopScope, id: string): Promise<Pick<Kept, 'kind' | 'turn'> | undefined> {
      return (await kept(scope.userId)).find(
        (stop) => stop.id === id && stop.conversationId === scope.conversationId,
      )
    },

    async paused(userId: string, through: readonly string[]): Promise<boolean> {
      return (await kept(userId)).some(
        ({ kind, conversationId }) => kind === 'paused' && through.includes(conversationId),
      )
    },
  }
}

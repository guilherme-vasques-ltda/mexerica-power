// What a call to an iPhone carries (MEP-194): its arguments on the way out and the iPhone's answer
// on the way back. Both are the person's own content, so nothing stores them: they stay in the
// memory of the replica whose tool sent the call. The replica the iPhone reaches asks it for the
// arguments over Redis pub/sub, and hands the answer back the same way, the way the computer's
// tunnel moves its frames (local-runtime/bus.ts). A published message is never written to disk.
// When the sending replica is gone nobody answers, and the call fails.
import { randomUUID } from 'node:crypto'

import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { redisEnabled } from '@/lib/redis'

import type { DeviceAppCall, DeviceAppResult } from './transport'
import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'

/** A call whose body this replica keeps until it is asked for, and whose answer it waits for. */
export type HeldCall = {
  /** The iPhone's answer, the first one handed back. */
  result: Promise<DeviceAppResult>
  /** Whether the answer came back already. */
  answered: () => boolean
  /** Forgets the body and stops listening. */
  release: () => void
}

export type DeviceAppBodyRelay = {
  /** Whether a call may go to an iPhone at all. */
  available: () => boolean
  /** Keeps the body here and resolves once it can be asked for: only then may the call be taken. */
  hold: (call: DeviceAppCall) => Promise<HeldCall>
  /** The body, from the replica that keeps it, once; null when nobody has it any more. */
  fetch: (id: string) => Promise<DeviceAppCall | null>
  /** Hands the answer to the replica that waits for it; false when nobody waits any more. */
  deliver: (id: string, result: DeviceAppResult) => Promise<boolean>
}

/** How long the replica the iPhone reaches waits for the body before giving the call up. */
export const FETCH_MS = 3_000

const callChannel = (id: string) => `mexerica:device-app:call:${id}`
const replyChannel = (id: string) => `mexerica:device-app:body:${id}:${randomUUID()}`

type Message = { t: 'want'; reply: string } | { t: 'result'; result: DeviceAppResult }

function parse(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

export function busBodyRelay(
  bus: TunnelBus,
  options: { available: () => boolean; fetchMs?: number },
): DeviceAppBodyRelay & { holding: () => number } {
  const held = new Set<string>()
  const fetchMs = options.fetchMs ?? FETCH_MS

  return {
    available: options.available,
    holding: () => held.size,
    hold: async (call) => {
      let body: DeviceAppCall | null = call
      let answered = false
      const { promise: result, resolve } = Promise.withResolvers<DeviceAppResult>()

      held.add(call.id)
      const off = await bus.subscribe(callChannel(call.id), (raw) => {
        const message = parse(raw) as Message | null

        if (message?.t === 'want' && body && typeof message.reply === 'string') {
          const sent = JSON.stringify(body)

          body = null
          void bus.publish(message.reply, sent).catch(() => 0)
        } else if (message?.t === 'result' && !answered) {
          answered = true
          resolve(message.result)
        }
      })

      return {
        result,
        answered: () => answered,
        release: () => {
          body = null
          held.delete(call.id)
          off()
        },
      }
    },
    fetch: async (id) => {
      const reply = replyChannel(id)
      const { promise: body, resolve } = Promise.withResolvers<DeviceAppCall | null>()
      const timer = setTimeout(() => {
        resolve(null)
      }, fetchMs)
      const off = await bus.subscribe(reply, (raw) => {
        const call = parse(raw) as DeviceAppCall | null

        resolve(call?.id === id ? call : null)
      })

      try {
        const message: Message = { t: 'want', reply }
        const heard = await bus.publish(callChannel(id), JSON.stringify(message)).catch(() => 0)

        return heard > 0 ? await body : null
      } finally {
        clearTimeout(timer)
        off()
      }
    },
    deliver: async (id, result) => {
      const message: Message = { t: 'result', result }

      return (await bus.publish(callChannel(id), JSON.stringify(message)).catch(() => 0)) > 0
    },
  }
}

export function busDeviceAppBodyRelay(): DeviceAppBodyRelay {
  return busBodyRelay(tunnelBus(), { available: redisEnabled })
}

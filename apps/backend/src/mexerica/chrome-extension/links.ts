// The Chrome side panels every server knows. With Redis a panel may reach any server and the turn that
// uses it may run on another (MEP-2656); without it there is one process, and hub.ts keeps them.
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { redisEnabled, withRedis } from '@/lib/redis'

import * as hub from './hub'
import { createSharedLinks } from './shared-links'

import type { ExtensionLinkRecord } from './hub'
import type { ExtensionCallResult, ExtensionServerEvent, RegisterLinkInput } from './protocol'
import type { SharedStore } from './shared-links'
import type { Redis } from 'ioredis'

export type SendArgs = Parameters<typeof hub.dispatchExtensionCall>[0] & {
  /** True once the call was cut, so one that did not go out yet never does. */
  cut?: () => boolean
}
export type PendingScope = { userId: string; teamId: string; sessionId: string }
export type PanelStream = {
  /** Shows the panel is still there. */
  beat: () => void
  /** `restarting`: this server is leaving; the panel comes back through another, its calls go on. */
  end: (restarting?: boolean) => void
}

export type ChromeLinks = {
  list: (userId: string, teamId?: string) => Promise<ExtensionLinkRecord[]>
  /** Rejects when the link is another person's. */
  register: (userId: string, input: RegisterLinkInput) => Promise<ExtensionLinkRecord>
  attach: (
    userId: string,
    linkId: string,
    handle: { send: (event: ExtensionServerEvent) => void; close: () => void },
  ) => Promise<PanelStream | null>
  send: (args: SendArgs) => Promise<ExtensionCallResult>
  /** Whose work a call still going on is, or null. */
  pending: (userId: string, linkId: string, callId: string) => Promise<PendingScope | null>
  settle: (
    userId: string,
    linkId: string,
    callId: string,
    result: ExtensionCallResult,
  ) => Promise<boolean>
  unregister: (userId: string, linkId: string) => Promise<boolean>
}

const inProcess: ChromeLinks = {
  list: async (userId, teamId) => hub.listExtensionLinks(userId, teamId),
  register: async (userId, input) => hub.registerExtensionLink(userId, input),
  attach: async (userId, linkId, handle) => {
    const detach = hub.attachExtensionStream(userId, linkId, handle)

    return detach && { beat: () => hub.touchExtensionLink(userId, linkId), end: () => detach() }
  },
  send: hub.dispatchExtensionCall,
  pending: async (...call) => hub.pendingCallOf(...call),
  settle: async (...answer) => hub.resolveExtensionCallResult(...answer),
  unregister: async (userId, linkId) => hub.unregisterExtensionLink(userId, linkId),
}

/** Fails instead of answering empty: "no pause" and "could not ask" must never look the same. */
async function ask<T>(op: (redis: Redis) => Promise<T>): Promise<T> {
  const answer = await withRedis(async (redis) => ({ value: await op(redis) }))

  if (!answer) throw new Error('Redis did not answer')

  return answer.value
}

const DELETE_IF_SAME = `if redis.call('HGET', KEYS[1], ARGV[1]) == ARGV[2] then
  return redis.call('HDEL', KEYS[1], ARGV[1])
end
return 0`

export const redisStore: SharedStore = {
  get: (key) => ask((redis) => redis.get(key)),
  set: async (key, value, ttlMs) => {
    await ask((redis) => redis.set(key, value, 'PX', ttlMs))
  },
  delete: async (key) => {
    await ask((redis) => redis.del(key))
  },
  fields: (key) => ask((redis) => redis.hgetall(key)),
  setField: async (key, field, value, ttlMs) => {
    await ask((redis) => redis.multi().hset(key, field, value).pexpire(key, ttlMs).exec())
  },
  deleteField: async (key, field, only) =>
    (await ask((redis) =>
      only === undefined ? redis.hdel(key, field) : redis.eval(DELETE_IF_SAME, 1, key, field, only),
    )) === 1,
}

let shared: ChromeLinks | undefined

export function chromeLinks(): ChromeLinks {
  if (!redisEnabled()) return inProcess
  shared ??= createSharedLinks({ bus: tunnelBus(), store: redisStore })

  return shared
}

/** Whether a panel of theirs is open. Not knowing counts as yes: what it guards is asked again then. */
export const chromeConnected = (userId: string, teamId: string): Promise<boolean> =>
  chromeLinks()
    .list(userId, teamId)
    .then(
      (links) => links.length > 0,
      () => true,
    )

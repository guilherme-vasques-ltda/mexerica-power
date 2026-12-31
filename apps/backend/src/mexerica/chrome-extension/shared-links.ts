// Chrome side panels over Redis: the server holding a panel's stream, the one running the turn and
// the one its answer reaches may all differ. Records live in Redis; calls and answers go on the bus.
import { randomUUID } from 'node:crypto'

import { logError } from '@/lib/observability'

import { CALL_TIMEOUT_MS, INTERACTIVE_TIMEOUT_MS, LINK_TTL_MS } from './hub'
import { isInteractive } from './protocol'
import { noPanel } from './no-panel'

import type { ExtensionLinkRecord } from './hub'
import type { ChromeLinks, PendingScope } from './links'
import type { ExtensionCallResult, ExtensionServerEvent } from './protocol'
import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'

/** Every operation rejects when the store cannot answer. */
export type SharedStore = {
  get: (key: string) => Promise<string | null>
  set: (key: string, value: string, ttlMs: number) => Promise<void>
  delete: (key: string) => Promise<void>
  fields: (key: string) => Promise<Record<string, string>>
  setField: (key: string, field: string, value: string, ttlMs: number) => Promise<void>
  /** With `only`, just when the field still holds that value. */
  deleteField: (key: string, field: string, only?: string) => Promise<boolean>
}

type ToPanel =
  { t: 'event'; event: ExtensionServerEvent } | { t: 'taken'; conn: string } | { t: 'removed' }

const KEEP_MS = 2 * LINK_TTL_MS
/** A panel whose server left comes back through another within seconds. */
const RETURN_MS = 8_000
const RETRY_MS = 250
const OFFLINE = 'The Chrome extension stream is offline.'

const linksKey = (userId: string) => `atlas:chrome:links:${userId}`
const connKey = (userId: string) => `atlas:chrome:conn:${userId}`
const seenKey = (userId: string) => `atlas:chrome:seen:${userId}`
const ownerKey = (linkId: string) => `atlas:chrome:owner:${linkId}`
const callKey = (callId: string) => `atlas:chrome:call:${callId}`
const panelChannel = (linkId: string) => `atlas:chrome:panel:${linkId}`
const answerChannel = (callId: string) => `atlas:chrome:answer:${callId}`

const stopped = (error: string): ExtensionCallResult => ({ ok: false, code: 'stopped', error })

export function createSharedLinks({
  bus,
  store,
  now = Date.now,
  returnMs = RETURN_MS,
}: {
  bus: Pick<TunnelBus, 'publish' | 'subscribe'>
  store: SharedStore
  now?: () => number
  returnMs?: number
}): ChromeLinks {
  const toPanel = (linkId: string, message: ToPanel) =>
    bus.publish(panelChannel(linkId), JSON.stringify(message))
  const answer = (callId: string, result: ExtensionCallResult) =>
    bus.publish(answerChannel(callId), JSON.stringify(result))
  const quietly = (work: Promise<unknown>) =>
    void work.catch((error: unknown) => logError('mexerica.chrome.shared_failed', error))
  const beat = (userId: string, linkId: string) =>
    store.setField(seenKey(userId), linkId, String(now()), KEEP_MS)

  const list: ChromeLinks['list'] = async (userId, teamId) => {
    const [links, conns, seen] = await Promise.all([
      store.fields(linksKey(userId)),
      store.fields(connKey(userId)),
      store.fields(seenKey(userId)),
    ])

    return Object.entries(links)
      .flatMap(([linkId, raw]) => {
        const link = JSON.parse(raw) as ExtensionLinkRecord
        const lastSeenAt = Number(seen[linkId] ?? 0)
        const live = conns[linkId] !== undefined && now() - lastSeenAt <= LINK_TTL_MS

        return live && (!teamId || link.teamId === teamId) ? [{ ...link, lastSeenAt }] : []
      })
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
  }

  const pending: ChromeLinks['pending'] = async (userId, linkId, callId) => {
    const raw = await store.get(callKey(callId))
    const call = raw ? (JSON.parse(raw) as PendingScope & { linkId: string }) : null

    return call?.userId === userId && call.linkId === linkId ? call : null
  }

  return {
    list,
    pending,

    async register(userId, input) {
      const owner = await store.get(ownerKey(input.linkId))

      if (owner && owner !== userId) throw new Error('Link belongs to another user')
      const before = (await store.fields(linksKey(userId)))[input.linkId]
      const at = now()
      const link: ExtensionLinkRecord = {
        ...input,
        userId,
        connectedAt: before ? (JSON.parse(before) as ExtensionLinkRecord).connectedAt : at,
        lastSeenAt: at,
      }

      await store.set(ownerKey(input.linkId), userId, KEEP_MS)
      await store.setField(linksKey(userId), input.linkId, JSON.stringify(link), KEEP_MS)
      await beat(userId, input.linkId)

      return link
    },

    async attach(userId, linkId, handle) {
      if (!(await store.fields(linksKey(userId)))[linkId]) return null
      const conn = randomUUID()
      const calls = new Map<string, number>()
      let ended = false
      let leave = () => {}
      const end = (why: string | null) => {
        if (ended) return
        ended = true
        leave()
        if (why === null) return
        for (const [callId, until] of calls)
          if (until > now()) quietly(answer(callId, stopped(why)))
        quietly(store.deleteField(connKey(userId), linkId, conn))
      }

      leave = await bus.subscribe(panelChannel(linkId), (raw) => {
        const message = JSON.parse(raw) as ToPanel

        if (ended || (message.t === 'taken' && message.conn === conn)) return
        if (message.t === 'event') {
          if (message.event.type === 'call')
            calls.set(message.event.callId, now() + INTERACTIVE_TIMEOUT_MS)
          handle.send(message.event)

          return
        }
        end(
          message.t === 'taken'
            ? 'The Chrome extension stream was replaced by a newer connection.'
            : 'The Chrome side panel disconnected.',
        )
        handle.close()
      })
      await store.setField(connKey(userId), linkId, conn, KEEP_MS)
      await beat(userId, linkId)
      await toPanel(linkId, { t: 'taken', conn })
      handle.send({ type: 'connected', linkId, serverTime: now() })

      return {
        beat: () => {
          for (const [callId, until] of calls) if (until <= now()) calls.delete(callId)
          quietly(
            Promise.all([
              beat(userId, linkId),
              store.setField(connKey(userId), linkId, conn, KEEP_MS),
              store.set(ownerKey(linkId), userId, KEEP_MS),
              store.fields(linksKey(userId)).then((links) => {
                const link = links[linkId]

                return link ? store.setField(linksKey(userId), linkId, link, KEEP_MS) : undefined
              }),
            ]),
          )
        },
        end: (restarting) => end(restarting ? null : 'The Chrome extension stream closed.'),
      }
    },

    async send(args) {
      const active = await list(args.userId, args.teamId)
      const link = args.linkId
        ? active.find(({ linkId }) => linkId === args.linkId)
        : (active.find(({ sessionId }) => sessionId === args.sessionId) ?? active[0])

      if (!link) return { ok: false, code: 'no_tab', error: noPanel(args.linkId) }
      const { linkId } = link
      const callId = randomUUID()
      const timeoutMs =
        args.timeoutMs ??
        (isInteractive(args.op, link.driverMode) ? INTERACTIVE_TIMEOUT_MS : CALL_TIMEOUT_MS)
      const { promise, resolve } = Promise.withResolvers<ExtensionCallResult>()
      const leave = await bus.subscribe(answerChannel(callId), (raw) =>
        resolve(JSON.parse(raw) as ExtensionCallResult),
      )
      let timer: ReturnType<typeof setTimeout> | undefined
      const cancel = () =>
        quietly(toPanel(linkId, { t: 'event', event: { type: 'cancel', callId } }))

      try {
        const { userId, teamId, sessionId, agentName, op, params } = args
        const scope = JSON.stringify({ userId, teamId, sessionId, linkId })

        await store.set(callKey(callId), scope, timeoutMs + returnMs)
        const event = { type: 'call', callId, sessionId, agentName, op, params } as const

        // Nobody listening means it did not go out: the panel may be on its way to another server.
        for (const until = now() + returnMs; ;) {
          if (args.cut?.()) return stopped('This work was stopped before anything was sent.')
          if ((await toPanel(linkId, { t: 'event', event })) > 0) break
          if (now() >= until) return stopped(OFFLINE)
          await new Promise((done) => setTimeout(done, RETRY_MS))
        }
        args.onSent?.(cancel)
        timer = setTimeout(() => {
          cancel()
          resolve({
            ok: false,
            code: 'timeout',
            error: 'The Chrome extension did not respond in time.',
          })
        }, timeoutMs)

        return await promise
      } finally {
        clearTimeout(timer)
        leave()
        quietly(store.delete(callKey(callId)))
      }
    },

    async settle(userId, linkId, callId, result) {
      if (!(await pending(userId, linkId, callId))) return false
      quietly(beat(userId, linkId))

      return (await answer(callId, result)) > 0
    },

    async unregister(userId, linkId) {
      if (!(await store.deleteField(linksKey(userId), linkId))) return false
      await Promise.all([
        store.deleteField(connKey(userId), linkId),
        store.deleteField(seenKey(userId), linkId),
        store.delete(ownerKey(linkId)),
      ])
      await toPanel(linkId, { t: 'removed' })

      return true
    },
  }
}

import { expect, test } from 'bun:test'

import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'

import { createSharedLinks } from './shared-links'
import { createSharedStops } from './shared-stops'

import type { ExtensionServerEvent, RegisterLinkInput } from './protocol'
import type { SharedStore } from './shared-links'
import type { StopPress } from './shared-stops'

const ANA = 'ana'
const TEAM = 'a'.repeat(24)
const LINK = '5c4f2d0e-1111-4222-8333-444455556666'
const input: RegisterLinkInput = {
  linkId: LINK,
  teamId: TEAM,
  sessionId: 'chat',
  driverMode: 'auto',
  backgroundMode: 'tab-group',
}
const call = {
  userId: ANA,
  teamId: TEAM,
  sessionId: 'chat',
  agentName: 'Bot',
  op: 'look' as const,
  params: {},
}

function memoryStore(): SharedStore {
  const values = new Map<string, string>()
  const hashes = new Map<string, Record<string, string>>()

  return {
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => {
      values.set(key, value)
    },
    delete: async (key) => {
      values.delete(key)
    },
    fields: async (key) => ({ ...hashes.get(key) }),
    setField: async (key, field, value) => {
      hashes.set(key, { ...hashes.get(key), [field]: value })
    },
    deleteField: async (key, field, only) => {
      const hash = hashes.get(key)

      if (hash?.[field] === undefined || (only !== undefined && hash[field] !== only)) return false
      delete hash[field]

      return true
    },
  }
}

/** Two servers sharing one Redis. */
function servers(returnMs = 300) {
  const shared = { bus: createLocalTunnelBus(), store: memoryStore(), returnMs }

  return { a: createSharedLinks(shared), b: createSharedLinks(shared), shared }
}

function panel() {
  const events: ExtensionServerEvent[] = []
  let closed = 0

  return {
    events,
    closed: () => closed,
    handle: {
      send: (event: ExtensionServerEvent) => {
        events.push(event)
      },
      close: () => {
        closed++
      },
    },
    called: async () => {
      for (let i = 0; i < 100; i++) {
        const found = events.findLast((event) => event.type === 'call')

        if (found?.type === 'call') return found
        await Bun.sleep(5)
      }
      throw new Error('No call reached the panel')
    },
  }
}

test('a turn on one server uses a panel held by another, answered through either', async () => {
  const { a, b } = servers()
  const chrome = panel()

  await a.register(ANA, input)
  // The panel registers on one server and opens its stream on the other.
  await b.attach(ANA, LINK, chrome.handle)
  expect((await a.list(ANA, TEAM)).map(({ linkId }) => linkId)).toEqual([LINK])
  const result = a.send(call)
  const { callId } = await chrome.called()

  expect(await b.pending(ANA, LINK, callId)).toMatchObject({ sessionId: 'chat', teamId: TEAM })
  expect(await b.settle('bia', LINK, callId, { ok: true })).toBe(false)
  expect(await b.settle(ANA, LINK, callId, { ok: true, data: 'page' })).toBe(true)
  expect(await result).toEqual({ ok: true, data: 'page' })
  await Bun.sleep(5)
  expect(await b.settle(ANA, LINK, callId, { ok: true })).toBe(false)
})

test('nobody else takes a panel, sees it or gets its calls', async () => {
  const { a, b } = servers()

  await a.register(ANA, input)
  await a.attach(ANA, LINK, panel().handle)
  await expect(b.register('bia', input)).rejects.toThrow('another user')
  expect(await b.attach('bia', LINK, panel().handle)).toBeNull()
  expect(await b.list('bia')).toEqual([])
  expect(await b.send({ ...call, userId: 'bia' })).toMatchObject({ code: 'no_tab' })
  expect(await b.unregister('bia', LINK)).toBe(false)
})

test('a call waits for the panel to come back when its server leaves', async () => {
  const { a, b } = servers(2_000)
  const before = panel()
  const after = panel()

  await a.register(ANA, input)
  const stream = await a.attach(ANA, LINK, before.handle)
  const underWay = b.send(call)
  const first = await before.called()

  stream!.end(true)
  // The one Chrome is already at still answers, through the server left.
  expect(await b.settle(ANA, LINK, first.callId, { ok: true, data: 1 })).toBe(true)
  expect(await underWay).toEqual({ ok: true, data: 1 })
  const waiting = b.send(call)

  await Bun.sleep(50)
  expect(before.events.filter(({ type }) => type === 'call')).toHaveLength(1)
  await b.attach(ANA, LINK, after.handle)
  const { callId } = await after.called()

  await b.settle(ANA, LINK, callId, { ok: true, data: 2 })
  expect(await waiting).toEqual({ ok: true, data: 2 })
})

test('a panel that closed, or was taken over elsewhere, stops its calls', async () => {
  const { a, b } = servers()
  const old = panel()

  await a.register(ANA, input)
  await a.attach(ANA, LINK, old.handle)
  const result = b.send(call)

  await old.called()
  const next = await b.attach(ANA, LINK, panel().handle)

  expect(await result).toMatchObject({ code: 'stopped' })
  expect(old.closed()).toBe(1)
  // The older stream ending later does not take the newer one off the list.
  expect(await a.list(ANA)).toHaveLength(1)
  next!.end()
  await Bun.sleep(5)
  expect(await a.list(ANA)).toEqual([])
})

test('a call cut before it went out never does', async () => {
  const { a, b } = servers(2_000)
  const chrome = panel()
  let cut = false

  await a.register(ANA, input)
  ;(await a.attach(ANA, LINK, chrome.handle))!.end(true)
  const result = b.send({ ...call, cut: () => cut })

  await Bun.sleep(20)
  cut = true
  await a.attach(ANA, LINK, chrome.handle)
  expect(await result).toMatchObject({ code: 'stopped' })
  expect(chrome.events.some(({ type }) => type === 'call')).toBe(false)
})

test('a pause pressed on one server stops every server, and one that starts later knows of it', async () => {
  const { shared } = servers()
  const pressed: string[] = []
  let done = true
  const server = (name: string) =>
    createSharedStops({
      ...shared,
      apply: async ({ kind }: StopPress) => {
        pressed.push(`${name} ${kind}`)

        return name === 'a' || done
      },
      leaseMs: 60_000,
      waitMs: 200,
    })
  const a = server('a')
  const b = server('b')
  const scope = { userId: ANA, conversationId: 'chat' }

  await b.listen()
  expect(await a.press({ kind: 'paused', scope, id: 'app', turn: 3 })).toBe(true)
  expect(new Set(pressed)).toEqual(new Set(['a paused', 'b paused']))
  const late = server('late')

  expect(await late.paused(ANA, ['other', 'chat'])).toBe(true)
  expect(await late.paused(ANA, ['other'])).toBe(false)
  expect(await late.paused('bia', ['chat'])).toBe(false)
  expect(await late.stateOf(scope, 'app')).toMatchObject({ kind: 'paused', turn: 3 })
  // Work still going on somewhere is never told as stopped.
  done = false
  expect(await a.press({ kind: 'ended', scope, id: 'app', turn: 0 })).toBe(false)
  done = true
  await a.press({ kind: 'running', scope, id: 'app', turn: 4 })
  expect(await late.paused(ANA, ['chat'])).toBe(false)
})

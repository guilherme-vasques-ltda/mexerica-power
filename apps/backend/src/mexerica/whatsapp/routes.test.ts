import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'

import { BridgeError } from './bridge-client'
import { memoryNumberStore } from './numbers'
import { DEFAULT_REPLY_LIMITS } from './reply-limits'
import { createMexericaWhatsappRoutes } from './routes'
import { DEFAULT_SETTINGS, RISK_NOTICE_VERSION } from './settings'
import { stillAllowedOf } from './stream-access'

import type { WhatsappLink } from './routes'
import type { PairingEvent } from './service-types'
import type { MexericaWhatsappSettings } from '@/config/mexerica-whatsapp'

useReservedBoundary(noReservedBots)

const owner = new ObjectId().toHexString()
const team = new ObjectId().toHexString()
const stranger = new ObjectId().toHexString()
const tokens: Record<string, object> = {
  owner: { user: { id: owner }, sessionId: 'app' },
  stranger: { user: { id: stranger }, sessionId: 'app' },
  cli: { user: { id: owner }, sessionId: 'app', cliToken: { id: 't1', kind: 'personal' } },
  run: { user: { id: owner }, sessionId: 'app', agentRun: true },
}

const members = new Set<string>()

useIdentity({
  authenticateToken: (token) => Promise.resolve((tokens[token] ?? null) as never),
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(
      (members.has(userId) && teamId === team ? { role: 'member', team: {} } : null) as never,
    ),
})

const on: MexericaWhatsappSettings = {
  enabled: true,
  bridgeUrl: 'unix:/run/x.sock',
  bridgeToken: 'x'.repeat(40),
  sessionKey: 'k'.repeat(64),
  sessionKeyPrevious: undefined,
}
const bot = new ObjectId().toHexString()
const base = `/${team}/bots/${bot}`

function setup(
  settings = on,
  clock = { now: new Date('2026-12-05T12:00:00Z') },
  host?: { ready: boolean; asked: unknown[] },
) {
  members.clear()
  members.add(owner)
  members.add(stranger)
  const numbers = memoryNumberStore()
  const calls: string[] = []
  const listeners = new Set<(event: PairingEvent) => void>()
  const bridge: {
    connected: boolean
    unlinked: boolean
    contentLeft?: true
    owns: boolean
    allow?: () => boolean
    pairFails?: string
  } = {
    connected: true,
    unlinked: true,
    owns: true,
  }
  const link: WhatsappLink = {
    connected: () => bridge.connected,
    async startPairing(number) {
      calls.push('pair')
      if (bridge.pairFails) throw new BridgeError(bridge.pairFails, 'no answer')

      return (await numbers.update(number.botId, {
        state: 'pairing',
        pairingUntil: new Date(clock.now.getTime() + 5 * 60_000),
      }))!
    },
    async pairingCode(_bot, _generation, phone) {
      calls.push(`code:${phone.length}`)

      return 'ABCD1234'
    },
    async disconnect(number) {
      calls.push('disconnect')
      await numbers.update(number.botId, { state: 'off', maskedNumber: null })

      return {
        unlinked: bridge.unlinked,
        ...(bridge.contentLeft ? { contentLeft: bridge.contentLeft } : {}),
      }
    },
    async forget(number) {
      calls.push('forget')
      await numbers.update(number.botId, { state: 'off', maskedNumber: null })
    },
    subscribe(_bot, _generation, listener) {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
  }
  const ownBot = async (userId: string, teamId: string, botId: string) =>
    bridge.owns && userId === owner && teamId === team && (botId === bot || botId === `${bot}#1`)
  const app = createMexericaWhatsappRoutes(settings, {
    numbers,
    link: () => link,
    ownBot,
    stillAllowed: async (access) =>
      bridge.allow ? bridge.allow() : stillAllowedOf(ownBot)(access),
    ...(host
      ? {
          hostReady: async (who: unknown) => {
            host.asked.push(who)

            return host.ready
          },
        }
      : {}),
    now: () => clock.now,
  }).onError(errorHandler)
  const call = async (method: string, path: string, token = 'owner', body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const text = await response.text()

    return { status: response.status, body: text ? JSON.parse(text) : null, response }
  }

  return { app, numbers, calls, call, listeners, clock, bridge }
}

describe('WhatsApp routes', () => {
  test('off: every route answers like a server without WhatsApp', async () => {
    const { call } = setup({ ...on, enabled: false })

    expect((await call('GET', '/capabilities')).status).toBe(404)
    expect((await call('GET', base)).status).toBe(404)
    expect((await call('GET', '/capabilities', 'nobody')).status).toBe(401)
  })

  test('capabilities announce the unofficial client, the notice version and the defaults', async () => {
    const { call } = setup()
    const { status, body, response } = await call('GET', '/capabilities')

    expect(status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(body).toMatchObject({
      version: 1,
      official: false,
      riskNoticeVersion: RISK_NOTICE_VERSION,
      defaults: DEFAULT_SETTINGS,
      botTools: { replyLimits: { perMinute: { min: 1, max: 20, default: 3 } } },
    })
  })

  test('only the owner, signed in to an app, reaches the bot', async () => {
    const { call } = setup()

    expect((await call('GET', base, 'stranger')).status).toBe(404)
    expect((await call('GET', base, 'cli')).status).toBe(403)
    expect((await call('GET', base, 'run')).status).toBe(403)
    expect((await call('POST', `${base}/pair`, 'cli')).status).toBe(403)
    expect((await call('GET', base)).body).toEqual({
      state: 'off',
      maskedNumber: null,
      pairedAt: null,
      settings: {
        ...DEFAULT_SETTINGS,
        retentionDays: 30,
        replyLimits: DEFAULT_REPLY_LIMITS,
        botReadsHistory: false,
      },
      riskAccepted: false,
      turnRefusal: null,
    })
  })

  test("a bot whose id has '#' never gets a number, since it would spell another bot's attempt", async () => {
    const { call, numbers } = setup()
    const craftedId = `${bot}#1`
    const crafted = `/${team}/bots/${encodeURIComponent(craftedId)}`

    expect((await call('GET', crafted)).status).toBe(404)
    expect((await call('POST', `${crafted}/pair`)).status).toBe(404)
    expect(await numbers.get(`${bot}#1`)).toBeNull()
  })

  test('an owner who left the team loses the bot at once', async () => {
    const { call } = setup()

    expect((await call('GET', base)).status).toBe(200)
    members.delete(owner)
    expect((await call('GET', base)).status).toBe(403)
    expect(
      (await call('POST', `${base}/risk`, 'owner', { version: RISK_NOTICE_VERSION })).status,
    ).toBe(403)
    expect((await call('POST', `${base}/pair`)).status).toBe(403)
  })

  test('the pairing window closes at five minutes for the code and the stream', async () => {
    const { call, calls, clock, numbers } = setup()

    await call('POST', `${base}/risk`, 'owner', { version: RISK_NOTICE_VERSION })
    await call('POST', `${base}/pair`)
    clock.now = new Date(clock.now.getTime() + 5 * 60_000 + 1000)
    const late = await call('POST', `${base}/pair/code`, 'owner', { phone: '5511999990000' })

    expect(late.body.error.code).toBe('pairing_expired')
    expect(calls).toEqual(['pair', 'disconnect'])
    expect((await numbers.get(bot))?.state).toBe('off')
    expect((await call('GET', `${base}/pair/events`)).status).toBe(409)
  })

  test('linking needs the current notice accepted first, and records when', async () => {
    const { call, calls, numbers } = setup()

    expect((await call('POST', `${base}/pair`)).body.error.code).toBe('risk_notice_required')
    expect((await call('POST', `${base}/risk`, 'owner', { version: 99 })).status).toBe(409)
    expect(
      (await call('POST', `${base}/risk`, 'owner', { version: RISK_NOTICE_VERSION })).body
        .riskAccepted,
    ).toBe(true)
    expect((await numbers.get(bot))?.risk?.acceptedAt).toBeInstanceOf(Date)
    expect((await call('POST', `${base}/pair`)).body.state).toBe('pairing')
    expect(calls).toEqual(['pair'])
  })

  test('with the bridge on the bot computer, the number says whether that computer runs it', async () => {
    const host = { ready: false, asked: [] as unknown[] }
    const { call } = setup(on, undefined, host)

    expect((await call('GET', base)).body.hostReady).toBe(false)
    host.ready = true
    expect((await call('GET', base)).body.hostReady).toBe(true)
    expect(host.asked).toEqual([
      { botId: bot, ownerId: owner, teamId: team },
      { botId: bot, ownerId: owner, teamId: team },
    ])
    expect((await setup().call('GET', base)).body).not.toHaveProperty('hostReady')
  })

  test('a bot computer away or without the bridge is told apart from a bridge that failed', async () => {
    const { call, bridge } = setup()

    await call('POST', `${base}/risk`, 'owner', { version: RISK_NOTICE_VERSION })
    for (const code of ['host_offline', 'capability_missing']) {
      bridge.pairFails = code
      const answer = await call('POST', `${base}/pair`)

      expect(answer.status).toBe(409)
      expect(answer.body.error.code).toBe('whatsapp_host_unavailable')
    }
    bridge.pairFails = 'timeout'
    const failed = await call('POST', `${base}/pair`)

    expect(failed.body.error.code).toBe('whatsapp_failed')
  })

  test('a pairing code only while pairing, for a well-formed number', async () => {
    const { call, calls } = setup()

    await call('POST', `${base}/risk`, 'owner', { version: RISK_NOTICE_VERSION })
    expect(
      (await call('POST', `${base}/pair/code`, 'owner', { phone: '5511999990000' })).status,
    ).toBe(409)
    await call('POST', `${base}/pair`)
    expect((await call('POST', `${base}/pair/code`, 'owner', { phone: '+55 11' })).status).toBe(400)
    expect(
      (await call('POST', `${base}/pair/code`, 'owner', { phone: '5511999990000' })).body,
    ).toEqual({ code: 'ABCD1234' })
    expect(calls).toEqual(['pair', 'code:13'])
  })

  test('settings keep the defaults for what was not sent and refuse unknown values', async () => {
    const { call } = setup()

    expect(
      (await call('PATCH', `${base}/settings`, 'owner', { wake: 'interval', intervalMinutes: 30 }))
        .body.settings,
    ).toEqual({
      ...DEFAULT_SETTINGS,
      wake: 'interval',
      intervalMinutes: 30,
      retentionDays: 30,
      replyLimits: DEFAULT_REPLY_LIMITS,
      botReadsHistory: false,
    })
    expect((await call('PATCH', `${base}/settings`, 'owner', { power: 'everything' })).status).toBe(
      400,
    )
    expect((await call('PATCH', `${base}/settings`, 'owner', { intervalMinutes: 5 })).status).toBe(
      400,
    )
    expect((await call('PATCH', `${base}/settings`, 'owner', { extra: 1 })).status).toBe(400)
    expect((await call('GET', base)).body.settings.wake).toBe('interval')
  })

  test('reply limits live beside the settings, merge field by field and refuse out-of-range values', async () => {
    const { call, numbers } = setup()

    expect(
      (await call('PATCH', `${base}/settings`, 'owner', { replyLimits: { perMinute: 5 } })).body
        .settings.replyLimits,
    ).toEqual({ ...DEFAULT_REPLY_LIMITS, perMinute: 5 })
    expect(
      (await call('PATCH', `${base}/settings`, 'owner', { replyLimits: { delaySeconds: 0 } })).body
        .settings.replyLimits,
    ).toEqual({ ...DEFAULT_REPLY_LIMITS, perMinute: 5, delaySeconds: 0 })
    for (const replyLimits of [{ perMinute: 0 }, { anyGapSeconds: 601 }, { other: 1 }])
      expect((await call('PATCH', `${base}/settings`, 'owner', { replyLimits })).status).toBe(400)
    expect((await numbers.get(bot))?.settings).toEqual({})
  })

  test('the bot reads imported history only once its owner turns it on, beside the settings', async () => {
    const { call, numbers } = setup()

    expect((await call('GET', '/capabilities')).body.inbox.history).toBe(true)
    expect(
      (await call('PATCH', `${base}/settings`, 'owner', { botReadsHistory: true })).body.settings
        .botReadsHistory,
    ).toBe(true)
    expect((await numbers.get(bot))?.botReadsHistory).toBe(true)
    expect((await numbers.get(bot))?.settings).toEqual({})
    expect(
      (await call('PATCH', `${base}/settings`, 'owner', { botReadsHistory: 'yes' })).status,
    ).toBe(400)
    await call('PATCH', `${base}/settings`, 'owner', { botReadsHistory: false })
    expect((await numbers.get(bot))?.botReadsHistory).toBe(false)
  })

  test('on the bot computer, the app is told whether the owner picked how long to keep', async () => {
    const { call } = setup({ ...on, host: true })
    const kept = async () => (await call('GET', base)).body.settings

    expect(await kept()).toMatchObject({ retentionDays: 30, retentionChosen: false })
    expect(
      (await call('PATCH', `${base}/settings`, 'owner', { power: 'view' })).body.settings,
    ).toMatchObject({ retentionChosen: false })
    await call('PATCH', `${base}/settings`, 'owner', { retentionDays: 30 })
    expect(await kept()).toMatchObject({ retentionDays: 30, retentionChosen: true })
  })

  test('the retention lives beside the settings, so a server from before the inbox keeps both', async () => {
    const { call, numbers } = setup()

    await call('PATCH', `${base}/settings`, 'owner', { power: 'reply-direct' })
    expect(
      (await call('PATCH', `${base}/settings`, 'owner', { retentionDays: 7 })).body.settings,
    ).toMatchObject({ power: 'reply-direct', retentionDays: 7 })
    expect((await call('PATCH', `${base}/settings`, 'owner', { retentionDays: 14 })).status).toBe(
      400,
    )
    const stored = await numbers.get(bot)

    // Only what was sent is stored; a server of any version reads the rest as its default.
    expect(stored?.settings).toEqual({ power: 'reply-direct' })
    expect(stored?.retentionDays).toBe(7)
    // What the previous server wrote back on its own PATCH: the settings object only.
    await numbers.update(bot, { settings: { ...DEFAULT_SETTINGS, wake: 'interval' } })
    expect((await call('GET', base)).body.settings).toMatchObject({
      wake: 'interval',
      retentionDays: 7,
    })
    // A future field in the stored settings does not reset the ones this server knows.
    await numbers.update(bot, { settings: { power: 'reply-groups', later: true } as never })
    expect((await call('GET', base)).body.settings).toMatchObject({ power: 'reply-groups' })
  })

  test('disconnect turns the number off; a second call is harmless', async () => {
    const { call, calls, numbers } = setup()

    await call('POST', `${base}/risk`, 'owner', { version: RISK_NOTICE_VERSION })
    await call('POST', `${base}/pair`)
    await numbers.update(bot, { state: 'connected', maskedNumber: '+55 •• ••••-••50' })
    expect((await call('POST', `${base}/pair`)).body.error.code).toBe('already_linked')
    expect((await call('DELETE', base)).body).toMatchObject({
      state: 'off',
      maskedNumber: null,
      result: 'unlinked',
    })
    expect((await call('DELETE', base)).body).toMatchObject({ state: 'off', result: 'already-off' })
    expect(calls).toEqual(['pair', 'disconnect'])
  })

  test('content left on the bot computer is said apart, under a result every app knows', async () => {
    const { call, numbers, bridge } = setup()

    await numbers.ensure({ botId: bot, teamId: team, ownerId: owner })
    await numbers.update(bot, { state: 'connected' })
    bridge.contentLeft = true
    expect((await call('DELETE', base)).body).toMatchObject({
      state: 'off',
      result: 'stopped',
      contentLeft: true,
    })
    await numbers.update(bot, { state: 'connected' })
    bridge.contentLeft = undefined
    expect((await call('DELETE', base)).body).not.toHaveProperty('contentLeft')
  })

  test('a disconnect that only stopped the socket says so, and without the bridge it is explicit', async () => {
    const { call, calls, numbers, bridge } = setup()

    await numbers.ensure({ botId: bot, teamId: team, ownerId: owner })
    await numbers.update(bot, { state: 'connected' })
    bridge.unlinked = false
    expect((await call('DELETE', base)).body).toMatchObject({ state: 'off', result: 'stopped' })

    await numbers.update(bot, { state: 'connected' })
    bridge.connected = false
    expect((await call('DELETE', base)).body.error.code).toBe('whatsapp_unavailable')
    expect((await numbers.get(bot))?.state).toBe('connected')
    expect((await call('DELETE', `${base}?local=true`)).body).toMatchObject({
      state: 'off',
      result: 'forgotten',
    })
    expect(calls).toEqual(['disconnect', 'forget'])
    expect((await call('GET', '/capabilities')).body.disconnect).toEqual({
      result: true,
      local: true,
    })
  })

  test('the pairing stream carries the QR and ends when linking ends', async () => {
    const { app, call, listeners } = setup()

    expect((await call('GET', `${base}/pair/events`)).status).toBe(409)
    await call('POST', `${base}/risk`, 'owner', { version: RISK_NOTICE_VERSION })
    await call('POST', `${base}/pair`)
    const response = await app.request(`${base}/pair/events`, {
      headers: { Authorization: 'Bearer owner' },
    })

    expect(response.status).toBe(200)
    await new Promise((resolve) => setTimeout(resolve, 10))
    for (const listener of listeners) {
      listener({ type: 'qr', generation: 0, qr: 'QR-DATA' })
      listener({
        type: 'state',
        generation: 0,
        state: 'connected',
        maskedNumber: '+55 •• ••••-••50',
      })
    }
    const text = await response.text()

    expect(text).toContain('event: qr')
    expect(text).toContain('QR-DATA')
    expect(text).toContain('"state":"connected"')
    expect(listeners.size).toBe(0)
  })

  const revocations: [string, (ctx: ReturnType<typeof setup>) => void][] = [
    ['the app session ends', () => delete tokens.owner],
    ['the owner leaves the team', () => members.delete(owner)],
    [
      'the bot changes hands',
      (ctx) => {
        ctx.bridge.owns = false
      },
    ],
  ]

  for (const [name, revoke] of revocations) {
    test(`the pairing stream closes before the next QR when ${name}, and cannot be resumed`, async () => {
      const ctx = setup()
      const saved = tokens.owner!

      try {
        await ctx.call('POST', `${base}/risk`, 'owner', { version: RISK_NOTICE_VERSION })
        await ctx.call('POST', `${base}/pair`)
        const response = await ctx.app.request(`${base}/pair/events`, {
          headers: { Authorization: 'Bearer owner' },
        })

        expect(response.status).toBe(200)
        await new Promise((resolve) => setTimeout(resolve, 10))
        revoke(ctx)
        for (const listener of ctx.listeners) listener({ type: 'qr', generation: 0, qr: 'QR-LATE' })
        const text = await response.text()

        expect(text).toContain('event: closed')
        expect(text).not.toContain('QR-LATE')
        expect(ctx.listeners.size).toBe(0)
        const again = await ctx.call('GET', `${base}/pair/events`)

        expect(again.status).toBeGreaterThanOrEqual(400)
      } finally {
        tokens.owner = saved
      }
    })
  }

  test('the recheck wants the same app session, not just the same person', async () => {
    const access = { token: 'owner', sessionId: 'app', userId: owner, teamId: team, botId: bot }

    members.add(owner)
    expect(await stillAllowedOf(async () => true)(access)).toBe(true)
    expect(await stillAllowedOf(async () => true)({ ...access, sessionId: 'other' })).toBe(false)
  })

  test('access is checked again before each QR, so a revocation between two writes stops the second', async () => {
    const ctx = setup()
    let checks = 0

    await ctx.call('POST', `${base}/risk`, 'owner', { version: RISK_NOTICE_VERSION })
    await ctx.call('POST', `${base}/pair`)
    ctx.bridge.allow = () => ++checks <= 2
    const response = await ctx.app.request(`${base}/pair/events`, {
      headers: { Authorization: 'Bearer owner' },
    })

    await new Promise((resolve) => setTimeout(resolve, 10))
    for (const listener of ctx.listeners) {
      listener({ type: 'qr', generation: 0, qr: 'QR-ONE' })
      listener({ type: 'qr', generation: 0, qr: 'QR-TWO' })
    }
    const text = await response.text()

    expect(text).toContain('QR-ONE')
    expect(text).not.toContain('QR-TWO')
    expect(text).toContain('event: closed')
    expect(checks).toBe(3)
  })
})

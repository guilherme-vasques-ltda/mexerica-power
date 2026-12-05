import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { memoryNumberStore } from './numbers'
import { createMexericaWhatsappRoutes } from './routes'
import { DEFAULT_SETTINGS, RISK_NOTICE_VERSION } from './settings'

import type { WhatsappLink } from './routes'
import type { PairingEvent } from './service-types'
import type { MexericaWhatsappSettings } from '@/config/mexerica-whatsapp'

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

function setup(settings = on, clock = { now: new Date('2026-12-05T12:00:00Z') }) {
  members.clear()
  members.add(owner)
  members.add(stranger)
  const numbers = memoryNumberStore()
  const calls: string[] = []
  const listeners = new Set<(event: PairingEvent) => void>()
  const link: WhatsappLink = {
    connected: () => true,
    async startPairing(number) {
      calls.push('pair')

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

      return { unlinked: true }
    },
    subscribe(_bot, _generation, listener) {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
  }
  const app = createMexericaWhatsappRoutes(settings, {
    numbers,
    link: () => link,
    ownBot: async (userId, teamId, botId) => userId === owner && teamId === team && botId === bot,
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

  return { app, numbers, calls, call, listeners, clock }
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
      settings: DEFAULT_SETTINGS,
      riskAccepted: false,
    })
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
    ).toEqual({ ...DEFAULT_SETTINGS, wake: 'interval', intervalMinutes: 30 })
    expect((await call('PATCH', `${base}/settings`, 'owner', { power: 'everything' })).status).toBe(
      400,
    )
    expect((await call('PATCH', `${base}/settings`, 'owner', { intervalMinutes: 5 })).status).toBe(
      400,
    )
    expect((await call('PATCH', `${base}/settings`, 'owner', { extra: 1 })).status).toBe(400)
    expect((await call('GET', base)).body.settings.wake).toBe('interval')
  })

  test('disconnect turns the number off; a second call is harmless', async () => {
    const { call, calls, numbers } = setup()

    await call('POST', `${base}/risk`, 'owner', { version: RISK_NOTICE_VERSION })
    await call('POST', `${base}/pair`)
    await numbers.update(bot, { state: 'connected', maskedNumber: '+55 •• ••••-••50' })
    expect((await call('POST', `${base}/pair`)).body.error.code).toBe('already_linked')
    expect((await call('DELETE', base)).body).toMatchObject({ state: 'off', maskedNumber: null })
    expect((await call('DELETE', base)).body.state).toBe('off')
    expect(calls).toEqual(['pair', 'disconnect'])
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
})

import { expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'

import { agentAccounts, connectAgent } from './agents'
import { isBridgeRequest } from './privacy'
import { createBotBridge } from './routes'

process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY ??= '34'.repeat(32)

const captain = {
  id: 'jam_fixture',
  projectId: 'project_fixture',
  name: 'Pomar',
  visibility: 'org',
  status: 'idle',
  archived: false,
}

function gate() {
  let stop!: () => void
  const until = new Promise<void>((resolve) => {
    stop = resolve
  })

  return { until, stop }
}

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'owner reads use fresh Mongo snapshots and discard text when local scope changes upstream',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')

    await connectDb()
    const owner = new ObjectId()
    const team = new ObjectId()
    const scope = { teamId: team.toHexString(), userId: owner.toHexString() }
    const now = new Date()
    const realFetch = globalThis.fetch
    const start = () => ({ entered: gate(), release: gate() })
    const key = `capy_${'x'.repeat(43)}`
    let flight: ReturnType<typeof start> | undefined
    const members = [{ userId: owner, joinedAt: now, role: 'ADMINISTRATOR' as const }]

    try {
      await users().insertOne({
        _id: owner,
        name: 'Fixture',
        username: scope.userId,
        email: `${scope.userId}@example.invalid`,
        language: 'pt-BR',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      await teams().insertOne({
        _id: team,
        name: 'Fixture',
        avatarUrl: '',
        ownerID: owner,
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members,
      })
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : input)

        expect(url.origin).toBe('https://api.capy.ai')
        expect(init?.method).toBe('GET')
        expect(init?.body).toBeUndefined()
        if (url.pathname.endsWith('/captains'))
          return Response.json({ items: [captain], cursor: null })
        if (url.pathname.endsWith('/messages')) {
          expect(isBridgeRequest()).toBe(true)
          if (flight) {
            flight.entered.stop()
            await flight.release.until
          }

          return Response.json({
            items: [{ id: 'event-fixture', source: 'assistant', text: 'Texto de prova' }],
            cursor: null,
            beforeCursor: null,
          })
        }
        expect(url.pathname.endsWith(`/${captain.id}`)).toBe(true)

        return Response.json(captain)
      }) as typeof fetch
      const app = new Hono().route(
        '/mexerica-bot-bridge',
        createBotBridge({ allowed: [scope], takeSlot: () => Promise.resolve('allowed') }),
      )
      const request = (token: string, body: unknown, routes = app) =>
        routes.request(`/mexerica-bot-bridge/owner/${scope.teamId}`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })

      await connectAgent(scope, 'capy', key)
      let token = await createUserSession(scope.userId)
      const switchedOff = new Hono().route(
        '/mexerica-bot-bridge',
        createBotBridge({
          allowed: [scope],
          offProviders: ['capy'],
          takeSlot: () => {
            throw new Error('Switched-off providers must not consume quota')
          },
        }),
      )
      const disabled = await request(token, { kind: 'capy-captains' }, switchedOff)
      const disabledConnect = await request(
        token,
        { kind: 'agent-connect', provider: 'capy', key },
        switchedOff,
      )

      expect(disabled.status).toBe(404)
      expect(await disabled.json()).toMatchObject({ error: { code: 'bridge_unavailable' } })
      expect(disabled.headers.get('Cache-Control')).toBe('no-store')
      expect(disabledConnect.status).toBe(404)
      expect(await disabledConnect.text()).not.toContain(key)
      expect(
        await (await request(token, { kind: 'capabilities' }, switchedOff)).json(),
      ).not.toHaveProperty('personalCapy')
      const hello: unknown = await db().command({ hello: 1 })
      const replicated = Boolean(hello && typeof hello === 'object' && 'setName' in hello)
      const capabilities = await request(token, { kind: 'capabilities' })

      expect(capabilities.status).toBe(200)
      if (!replicated) {
        expect(await capabilities.json()).not.toHaveProperty('personalCapy')
        const unsupported = await request(token, { kind: 'capy-captains' })

        expect(unsupported.status).toBe(503)

        return
      }
      expect(await capabilities.json()).toMatchObject({ personalCapy: 3 })
      const noQuota = new Hono().route(
        '/mexerica-bot-bridge',
        createBotBridge({ allowed: [scope], takeSlot: async () => 'unavailable' }),
      )
      const outage = await request(token, { kind: 'capy-captains' }, noQuota)

      expect(outage.status).toBe(503)
      expect(await outage.json()).toMatchObject({ error: { code: 'bridge_temporary' } })
      if (!config.redis.enabled) {
        const noRedis = new Hono().route(
          '/mexerica-bot-bridge',
          createBotBridge({ allowed: [scope] }),
        )
        const offer = await request(token, { kind: 'capabilities' }, noRedis)

        expect(offer.status).toBe(200)
        expect(await offer.json()).not.toHaveProperty('personalCapy')
      }
      const getHistory = async () => {
        const list = await request(token, { kind: 'capy-captains' })

        expect(list.status).toBe(200)
        const data = (await list.json()) as { revision: string }

        return {
          kind: 'capy-history',
          captain: captain.id,
          projectId: captain.projectId,
          revision: data.revision,
        }
      }

      const positive = await request(token, await getHistory())

      expect(positive.status).toBe(200)
      expect(await positive.text()).toContain('Texto de prova')
      for (const revoke of [
        () => userSessions().deleteMany({ userId: scope.userId }),
        () => teams().updateOne({ _id: team }, { $set: { members: [] } }),
        () => connectAgent(scope, 'capy', `capy_${'y'.repeat(43)}`),
      ]) {
        const op = await getHistory()
        const current = start()

        flight = current
        const pending = request(token, op)

        await current.entered.until
        try {
          await revoke()
        } finally {
          current.release.stop()
        }
        const refused = await pending

        expect(refused.status).not.toBe(200)
        expect(await refused.text()).not.toContain('Texto de prova')
        flight = undefined
        await teams().updateOne({ _id: team }, { $set: { members } })
        token = await createUserSession(scope.userId)
      }
      expect(await agentAccounts().findOne(scope)).not.toHaveProperty('capySelected')
      expect((await request(token, { kind: 'capy-select', captain: captain.id })).status).toBe(400)
    } finally {
      globalThis.fetch = realFetch
      await agentAccounts().deleteMany(scope)
      await userSessions().deleteMany({ userId: scope.userId })
      await teams().deleteOne({ _id: team })
      await users().deleteOne({ _id: owner })
      await closeDb()
    }
  },
  20_000,
)

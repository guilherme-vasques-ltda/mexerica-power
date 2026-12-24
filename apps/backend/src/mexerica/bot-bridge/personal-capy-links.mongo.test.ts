import { expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'

import { projects } from '../projects/store'

import { agentAccounts, connectAgent, disconnectAgent, personalCapyAccount } from './agents'
import { CAPY_LINK_LIMIT } from './personal-capy-link-write'
import { createBotBridge } from './routes'

process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY ??= '34'.repeat(32)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'each person keeps their own links, over the team projects they can see',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')

    await connectDb()
    const hello: unknown = await db().command({ hello: 1 })

    if (!(hello && typeof hello === 'object' && 'setName' in hello)) return
    const ana = new ObjectId()
    const bia = new ObjectId()
    const team = new ObjectId()
    const teamId = team.toHexString()
    // Ana's second team, which Bia is not in.
    const second = new ObjectId()
    const secondId = second.toHexString()
    const elsewhere = '33333333-3333-4333-8333-333333333333'
    const now = new Date()
    const realFetch = globalThis.fetch
    const scope = (user: ObjectId) => ({ teamId, userId: user.toHexString() })
    const inSecond = (user: ObjectId) => ({ teamId: secondId, userId: user.toHexString() })
    const shared = '11111111-1111-4111-8111-111111111111'
    const closed = '22222222-2222-4222-8222-222222222222'
    const captain = {
      id: 'jam_fixture',
      projectId: 'capy_fixture',
      name: 'Pomar',
      status: 'idle',
      archived: false,
    }
    const project = (id: string, visibility: 'team' | 'private', owner: ObjectId) => ({
      _id: id,
      teamId,
      name: id,
      folder: id,
      repos: [],
      instructions: '',
      visibility,
      memberIds: [],
      createdBy: owner.toHexString(),
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })

    try {
      for (const user of [ana, bia])
        await users().insertOne({
          _id: user,
          name: 'Fixture',
          username: user.toHexString(),
          email: `${user.toHexString()}@example.invalid`,
          language: 'pt-BR',
          avatarURL: '',
          createdAt: now,
          updatedAt: now,
        })
      await teams().insertOne({
        _id: team,
        name: 'Fixture',
        avatarUrl: '',
        ownerID: ana,
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: [ana, bia].map((userId) => ({
          userId,
          joinedAt: now,
          role: 'ADMINISTRATOR' as const,
        })),
      })
      await projects().insertMany([project(shared, 'team', ana), project(closed, 'private', bia)])
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : input)

        expect(url.origin).toBe('https://api.capy.ai')
        expect(init?.method).toBe('GET')
        if (url.pathname.endsWith('/captains'))
          return Response.json({ items: [captain], cursor: null })

        return Response.json(
          url.pathname.includes('/projects/') ? { id: captain.projectId } : captain,
        )
      }) as typeof fetch
      await connectAgent(scope(ana), 'capy', `capy_${'x'.repeat(43)}`)
      await connectAgent(scope(bia), 'capy', `capy_${'y'.repeat(43)}`)
      const app = new Hono().route(
        '/mexerica-bot-bridge',
        createBotBridge({
          allowed: [scope(ana), scope(bia), inSecond(ana), inSecond(bia)],
          takeSlot: async () => 'allowed',
        }),
      )
      const send = async (user: ObjectId, body: object, at = teamId) => {
        const response = await app.request(`/mexerica-bot-bridge/owner/${at}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${await createUserSession(user.toHexString())}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        })

        return { status: response.status, body: (await response.json()) as Tree }
      }
      const tree = async (user: ObjectId) => (await send(user, { kind: 'capy-tree' })).body
      const link = async (user: ObjectId, target: string | null, source = 'captain') =>
        send(user, {
          kind: 'capy-link',
          revision: (await tree(user)).revision,
          source,
          sourceId: source === 'captain' ? captain.id : captain.projectId,
          mexericaProject: target,
        })

      expect((await send(ana, { kind: 'capabilities' })).body).toMatchObject({ capyProjects: 1 })
      // Bia's private project is not Ana's to use, even as an administrator.
      expect((await link(ana, closed)).status).toBe(404)
      expect((await link(ana, shared)).status).toBe(200)
      expect((await link(ana, shared, 'project')).status).toBe(200)
      expect((await tree(ana)).captains).toMatchObject([
        { id: captain.id, mexericaProject: shared },
      ])
      expect(await tree(bia)).toMatchObject({ links: [], captains: [] })

      // The same person keeps each team apart: links, destinations and membership.
      await teams().insertOne({
        _id: second,
        name: 'Second fixture',
        avatarUrl: '',
        ownerID: ana,
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: [{ userId: ana, joinedAt: now, role: 'ADMINISTRATOR' as const }],
      })
      await projects().insertOne({ ...project(elsewhere, 'team', ana), teamId: secondId })
      await connectAgent(inSecond(ana), 'capy', `capy_${'x'.repeat(43)}`)
      const there = async (user: ObjectId, body: object) => send(user, body, secondId)
      const treeThere = async () => (await there(ana, { kind: 'capy-tree' })).body
      const linkThere = async (target: string | null) =>
        there(ana, {
          kind: 'capy-link',
          revision: (await treeThere()).revision,
          source: 'captain',
          sourceId: captain.id,
          mexericaProject: target,
        })

      expect(await treeThere()).toMatchObject({ links: [], captains: [] })
      expect((await linkThere(shared)).status).toBe(404)
      expect((await linkThere(elsewhere)).status).toBe(200)
      expect((await treeThere()).captains).toMatchObject([{ mexericaProject: elsewhere }])
      expect(JSON.stringify(await tree(ana))).not.toContain(elsewhere)
      expect((await there(bia, { kind: 'capy-tree' })).status).toBe(404)
      expect((await linkThere(null)).status).toBe(200)
      expect((await tree(ana)).captains).toMatchObject([{ mexericaProject: shared }])

      expect((await link(bia, closed)).status).toBe(200)
      expect((await tree(bia)).captains).toMatchObject([{ mexericaProject: closed }])
      expect(JSON.stringify(await tree(ana))).not.toContain(closed)

      expect((await link(ana, null)).status).toBe(200)
      expect((await link(ana, null, 'project')).status).toBe(200)
      expect(await tree(ana)).toMatchObject({ links: [], captains: [] })

      // Writes that arrive together cannot pass the limit.
      const at = (n: number) => ({
        source: 'captain' as const,
        sourceId: `jam_${n}`,
        mexericaProject: shared,
      })

      await agentAccounts().updateOne(scope(ana), {
        $set: { links: Array.from({ length: CAPY_LINK_LIMIT - 1 }, (_, n) => at(n)) },
      })
      const session = db().client.startSession()
      const saved = await personalCapyAccount(scope(ana), session)

      await session.endSession()
      if (!saved) throw new Error('Connection expected')
      const stored = async () => (await agentAccounts().findOne(scope(ana)))?.links
      const raced = await Promise.all(
        Array.from({ length: 8 }, (_, n) => saved.save(at(CAPY_LINK_LIMIT + n))),
      )

      expect(raced.filter(Boolean)).toHaveLength(1)
      expect(await stored()).toHaveLength(CAPY_LINK_LIMIT)
      expect(await saved.save({ ...at(0), mexericaProject: closed })).toBe(true)
      expect(await saved.save({ ...at(0), mexericaProject: null })).toBe(true)
      expect(await stored()).toHaveLength(CAPY_LINK_LIMIT - 1)

      // A replaced key keeps the person's links; disconnecting removes them with the key.
      await connectAgent(scope(bia), 'capy', `capy_${'z'.repeat(43)}`)
      expect((await tree(bia)).links).toHaveLength(1)
      await projects().updateOne({ _id: closed }, { $set: { createdBy: ana.toHexString() } })
      expect(await tree(bia)).toMatchObject({ links: [], captains: [] })
      await disconnectAgent(scope(bia), 'capy')
      expect(await tree(bia)).toEqual({ connected: false } as Tree)
      expect(await agentAccounts().findOne(scope(bia))).toBeNull()
    } finally {
      globalThis.fetch = realFetch
      await agentAccounts().deleteMany({ teamId: { $in: [teamId, secondId] } })
      await projects().deleteMany({ teamId: { $in: [teamId, secondId] } })
      await userSessions().deleteMany({
        userId: { $in: [ana.toHexString(), bia.toHexString()] },
      })
      await teams().deleteMany({ _id: { $in: [team, second] } })
      await users().deleteMany({ _id: { $in: [ana, bia] } })
      await closeDb()
    }
  },
  30_000,
)

type Tree = {
  connected: boolean
  revision: string
  links: unknown[]
  captains: unknown[]
}

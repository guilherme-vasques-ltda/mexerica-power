// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { expect, setSystemTime, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import * as channelChat from '@/lib/agent/channel-chat'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import * as transcript from '@/lib/agent/db/transcript'
import { closeDb, connectDb, db } from '@/lib/db'
import { cliTokens, mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { signNuphosToken } from '@/lib/identity/token'
import * as outbound from '@/lib/net/safe-outbound'

import { bellSealer, ringDueBells } from './bell'
import { createBotBridge } from './routes'
import { bridgeLinks } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AuthVariables } from '@/middleware/auth'

process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY ??= '22'.repeat(32)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'signed-in private bridge persists scoped posts without waking the channel',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
    const owner = new ObjectId(),
      guest = new ObjectId(),
      team = new ObjectId(),
      otherTeam = new ObjectId()
    const userId = owner.toHexString(),
      otherId = guest.toHexString(),
      teamId = team.toHexString(),
      otherTeamId = otherTeam.toHexString()
    const deletions = db().collection<{ _id: string; dueAt: Date }>('account_deletion_requests')
    const privateChat = randomUUID(),
      room = randomUUID(),
      museRoom = randomUUID(),
      unrelated = randomUUID(),
      foreignChat = randomUUID()
    const botA = randomUUID(),
      botB = randomUUID()
    const now = new Date()
    const row = (sessionId: string, actor = userId): AgentConversation => ({
      sessionId,
      teamId,
      userId: actor,
      title: 'Synthetic',
      firstMessage: '',
      createdAt: now,
      lastActiveAt: now,
      messageCount: 0,
      generalAccess: 'none',
    })
    const wake = spyOn(channelChat, 'wakeChannelAgents')
    const normalPost = spyOn(channelChat, 'postChannelMessage')

    try {
      await users().insertMany(
        [owner, guest].map((_id) => ({
          _id,
          name: 'Synthetic holder',
          username: _id.toHexString(),
          email: `${_id.toHexString()}@example.invalid`,
          language: 'pt-BR',
          avatarURL: '',
          createdAt: now,
          updatedAt: now,
        })),
      )
      await teams().insertOne({
        _id: team,
        name: 'Synthetic team',
        avatarUrl: '',
        ownerID: owner,
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: [owner, guest].map((id) => ({
          userId: id,
          joinedAt: now,
          role: 'ADMINISTRATOR' as const,
        })),
      })
      await teams().insertOne({
        _id: otherTeam,
        name: 'Other synthetic team',
        avatarUrl: '',
        ownerID: guest,
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: [{ userId: guest, joinedAt: now, role: 'ADMINISTRATOR' }],
      })
      await agentConversations().insertMany([
        { ...row(foreignChat, otherId), teamId: otherTeamId, kind: 'channel' },
        { ...row(privateChat), kind: 'channel' },
        { ...row(room), kind: 'channel', agentSessionIds: [botA, botB] },
        { ...row(museRoom), kind: 'channel' },
        { ...row(unrelated, otherId), kind: 'channel' },
        { ...row(botA), avatar: 'test' },
        { ...row(botB), avatar: 'test' },
      ])
      const token = await createUserSession(userId),
        foreign = await createUserSession(otherId)
      const takeSlot = async () => 'allowed' as const
      const bridge = () => createBotBridge({ allowed: [], global: true, prefix: '', takeSlot })
      let app = bridge()
      const mutate = (body: unknown, auth = token, targetTeam = teamId, target = app) =>
        target.request(`/owner/${targetTeam}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      const rpc = async (name: string, args: object, key: string, target = app) => {
        const response = await target.request('/mcp', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        })

        return { status: response.status, body: response.ok ? await response.json() : null }
      }
      const accept = { kind: 'invite', name: 'Sabiá', account: 'Conta A' }

      expect((await mutate(accept, signNuphosToken(userId, 60))).status).toBe(403)
      const cli = await mintCliToken({ kind: 'personal', userId, name: 'Fixture' })

      expect((await mutate(accept, cli.token)).status).toBe(403)
      for (const variant of ['conversationAgent', 'previewConversationOwnerUserId'] as const) {
        const blocked = new Hono<{ Variables: AuthVariables & { conversationAgent?: unknown } }>()
          .use('*', async (c, next) => {
            c.set(variant, userId)
            await next()
          })
          .route('/', bridge())

        expect(
          (
            await blocked.request(`/owner/${teamId}`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify(accept),
            })
          ).status,
        ).toBe(403)
      }
      const offer = (await (await mutate(accept)).json()) as { id: string; code: string }
      const enrollment = { ...offer, kind: 'enroll' }

      expect((await mutate(enrollment, foreign)).status).toBe(404)
      const { credential } = (await (await mutate(enrollment)).json()) as { credential: string }

      expect((await mutate(enrollment)).status).toBe(404)
      const direct = { kind: 'attach', id: offer.id, channel: privateChat, mode: 'direct' }

      expect((await mutate(direct, foreign)).status).not.toBe(200)
      expect((await mutate({ ...direct, channel: unrelated })).status).toBe(404)
      expect((await mutate(direct)).status).toBe(200)
      expect((await mutate({ ...direct, channel: room, mode: 'room' })).status).toBe(200)
      expect(await (await mutate({ kind: 'list' }, foreign)).json()).toEqual([])
      expect(await (await mutate({ kind: 'list' })).json()).toMatchObject([
        { id: offer.id, seenAt: null },
      ])
      expect(await (await mutate({ kind: 'capabilities' })).json()).toMatchObject({
        providers: [{ id: 'grok' }, { id: 'muse' }, { id: 'dots' }],
        delivery: 1,
      })
      expect((await mutate({ ...accept, provider: 'capy' })).status).toBe(400)
      const muse = (await (
        await mutate({ ...accept, name: 'Muse', provider: 'muse' })
      ).json()) as typeof offer

      const museKey = (
        (await (await mutate({ ...muse, kind: 'enroll' })).json()) as { credential: string }
      ).credential
      const byAddress = (
        secret: string,
        headers: Record<string, string> = {},
        body: object = { method: 'tools/list' },
      ) =>
        app.request(`/k/${secret}/mcp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...body }),
        })

      expect(await (await mutate({ kind: 'capabilities' })).json()).toMatchObject({
        privateAddress: ['muse', 'dots'],
      })
      const dotsOff = createBotBridge({
        allowed: [],
        global: true,
        prefix: '',
        takeSlot,
        offProviders: ['dots'],
      })

      expect(
        (await mutate({ ...accept, name: 'Dots', provider: 'dots' }, token, teamId, dotsOff))
          .status,
      ).toBe(404)
      expect(
        await (await mutate({ kind: 'capabilities' }, token, teamId, dotsOff)).json(),
      ).toMatchObject({ privateAddress: ['muse'] })
      const dots = (await (
        await mutate({ ...accept, name: 'Dots', provider: 'dots' })
      ).json()) as typeof offer
      const dotsKey = (
        (await (await mutate({ ...dots, kind: 'enroll' })).json()) as { credential: string }
      ).credential

      expect((await byAddress(dotsKey)).status).toBe(200)
      const hours = {
        kind: 'schedule',
        id: dots.id,
        from: 9,
        to: 17,
        timeZone: 'America/Sao_Paulo',
      }

      expect((await mutate({ ...hours, from: 18 })).status).toBe(400)
      expect((await mutate({ ...hours, to: 24 })).status).toBe(400)
      expect((await mutate({ ...hours, timeZone: 'Mars/Base' })).status).toBe(400)
      expect((await mutate(hours, foreign)).status).toBe(404)
      expect((await mutate({ ...hours, id: offer.id })).status).toBe(404)
      expect((await mutate(hours)).status).toBe(200)
      expect(
        ((await (await mutate({ kind: 'list' })).json()) as { id: string }[]).find(
          (link) => link.id === dots.id,
        ),
      ).toMatchObject({ schedule: { from: 9, to: 17, timeZone: 'America/Sao_Paulo' } })
      await mutate({ kind: 'revoke', id: dots.id })
      expect((await byAddress(museKey)).status).toBe(200)
      // A Grok link keeps its header: its secret in the address opens nothing.
      expect((await byAddress(credential)).status).toBe(401)
      expect((await byAddress(credential, { Authorization: `Bearer ${museKey}` })).status).toBe(401)
      expect((await rpc('pull_directed_message', {}, museKey)).status).toBe(200)
      expect((await mutate({ kind: 'rotate', id: muse.id }, foreign)).status).toBe(404)
      const rotated = (await (await mutate({ kind: 'rotate', id: muse.id })).json()) as {
        credential: string
      }

      expect(rotated.credential).toMatch(/^[\w-]{43}$/u)
      expect(rotated.credential).not.toBe(museKey)
      expect((await byAddress(museKey)).status).toBe(401)
      expect((await rpc('pull_directed_message', {}, museKey)).status).toBe(401)
      expect((await byAddress(rotated.credential)).status).toBe(200)
      expect(JSON.stringify(await bridgeLinks().findOne({ _id: muse.id }))).not.toContain(
        rotated.credential,
      )
      const listed = (await (await mutate({ kind: 'list' })).json()) as { id: string }[]

      expect(listed.find((link) => link.id === muse.id)).toMatchObject({
        provider: 'Muse',
        providerId: 'muse',
        wake: 'poll',
      })
      const readGrants = async (id: string) => {
        const links = (await (await mutate({ kind: 'list' })).json()) as {
          id: string
          conversations: {
            channel: string
            kind: string
            paused?: boolean
            waiting: boolean
            delivery?: Record<string, unknown>
          }[]
        }[]

        return links
          .find((link) => link.id === id)
          ?.conversations.map(({ channel, kind, paused, waiting, delivery }) => ({
            channel,
            kind,
            ...(paused && { paused }),
            waiting,
            ...(delivery && { delivery }),
          }))
      }

      expect(
        (await mutate({ kind: 'attach', id: muse.id, channel: museRoom, mode: 'room' })).status,
      ).toBe(200)
      const museTurn = (await (
        await mutate({
          kind: 'ask',
          id: muse.id,
          channel: museRoom,
          request: randomUUID(),
          text: 'Muse A',
        })
      ).json()) as { id: string }
      const museDelivery = async () => (await readGrants(muse.id))?.[0]?.delivery
      const visit = { method: 'tools/call', params: { name: 'check_in', arguments: {} } }

      expect(await museDelivery()).toEqual({ requestId: museTurn.id })
      const view = (await (await byAddress(rotated.credential, {}, visit)).json()) as {
        result: { structuredContent: { pending_rooms: string[] } }
      }
      const [handle] = view.result.structuredContent.pending_rooms

      expect(view).toMatchObject({ result: { structuredContent: { waiting: [] } } })
      expect(handle).toBeString()
      expect(JSON.stringify(view)).not.toContain(museRoom)
      expect(JSON.stringify(view)).not.toContain('Muse A')
      expect(await museDelivery()).toEqual({ requestId: museTurn.id })
      expect(
        await (
          await byAddress(
            rotated.credential,
            {},
            {
              ...visit,
              params: { ...visit.params, arguments: { room_id: handle } },
            },
          )
        ).json(),
      ).toMatchObject({
        result: { structuredContent: { waiting: [{ request_id: museTurn.id, text: 'Muse A' }] } },
      })
      expect(await museDelivery()).toEqual({
        requestId: museTurn.id,
        fetchedAt: expect.any(String),
      })
      const museReply = {
        method: 'tools/call',
        params: {
          name: 'return_directed_reply',
          arguments: { room_id: handle, request_id: museTurn.id, text: 'Muse B' },
        },
      }

      expect(await (await byAddress(rotated.credential, {}, museReply)).json()).toMatchObject({
        result: { structuredContent: { status: 'applied' } },
      })
      const museAnswered = await museDelivery()

      expect(await (await byAddress(rotated.credential, {}, visit)).text()).not.toContain(handle!)

      expect(museAnswered).toEqual({
        requestId: museTurn.id,
        fetchedAt: expect.any(String),
        answeredAt: expect.any(String),
      })
      expect(await (await byAddress(rotated.credential, {}, museReply)).json()).toMatchObject({
        result: { structuredContent: { status: 'duplicate' } },
      })
      expect(await museDelivery()).toEqual(museAnswered)
      const headerTurn = (await (
        await mutate({
          kind: 'ask',
          id: muse.id,
          channel: museRoom,
          request: randomUUID(),
          text: 'Muse Header',
        })
      ).json()) as { id: string }

      expect(
        (await rpc('pull_directed_message', { room_id: museRoom }, rotated.credential)).body,
      ).toMatchObject({ result: { structuredContent: { request: { id: headerTurn.id } } } })
      expect(await museDelivery()).toEqual({
        requestId: headerTurn.id,
        fetchedAt: expect.any(String),
      })
      await mutate({ kind: 'pause', id: muse.id, channel: museRoom, paused: true })
      expect((await rpc('check_in', { room_id: handle }, rotated.credential)).body).toMatchObject({
        result: { isError: true },
      })
      await mutate({ kind: 'revoke', id: muse.id })
      expect(await readGrants(muse.id)).toBeUndefined()
      expect((await byAddress(rotated.credential)).status).toBe(401)
      expect((await mutate({ kind: 'rotate', id: muse.id })).status).toBe(404)
      expect((await mutate(accept, token, otherTeamId)).status).toBe(404)
      expect((await mutate({ ...direct, channel: foreignChat })).status).toBe(404)
      const otherOffer = (await (await mutate(accept, foreign, otherTeamId)).json()) as typeof offer
      const otherEnrollment = await mutate({ ...otherOffer, kind: 'enroll' }, foreign, otherTeamId)
      const otherCredential = ((await otherEnrollment.json()) as { credential: string }).credential

      expect(otherEnrollment.status).toBe(200)
      expect(
        (await mutate({ ...direct, id: otherOffer.id, channel: foreignChat }, foreign, otherTeamId))
          .status,
      ).toBe(200)
      expect(
        (await mutate({ ...direct, id: otherOffer.id, channel: unrelated }, foreign)).status,
      ).toBe(409)
      expect(
        (await agentConversations().findOne({ teamId, sessionId: unrelated }))
          ?.externalBotDirectLink,
      ).toBeUndefined()
      expect(await (await mutate({ kind: 'list' }, foreign, otherTeamId)).json()).toMatchObject([
        { id: otherOffer.id },
      ])
      expect(
        (await rpc('pull_directed_message', { room_id: room }, otherCredential)).body,
      ).toMatchObject({ result: { isError: true } })
      const disabled = createBotBridge({
        allowed: [],
        global: true,
        disabledTeams: [otherTeamId],
        prefix: '',
        takeSlot,
      })

      expect((await mutate({ kind: 'list' }, foreign, otherTeamId, disabled)).status).toBe(404)
      expect((await rpc('pull_directed_message', {}, otherCredential, disabled)).status).toBe(401)
      expect((await rpc('pull_directed_message', {}, credential, disabled)).status).toBe(200)
      await mutate({ kind: 'revoke', id: offer.id }, foreign, otherTeamId)
      expect((await rpc('pull_directed_message', {}, credential)).status).toBe(200)
      const prefix = '/mexerica-bot-bridge'
      const pilot = new Hono().route(
        prefix,
        createBotBridge({ allowed: [{ teamId, userId }], prefix, takeSlot }),
      )
      const listPilot = (auth: string) =>
        pilot.request(`${prefix}/owner/${teamId}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'list' }),
        })

      expect((await listPilot(foreign)).status).toBe(404)
      expect((await listPilot(token)).status).toBe(200)
      expect(
        (
          await pilot.request(`${prefix}/mcp`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
          })
        ).status,
      ).toBe(200)
      expect(await (await mutate({ kind: 'list' })).json()).toEqual([
        {
          id: offer.id,
          name: 'Sabiá',
          account: 'Conta A',
          provider: 'Grok Bot',
          activation: 'manual',
          providerId: 'grok',
          wake: 'bell',
          seenAt: expect.any(String),
          expiresAt: expect.any(String),
          renews: true,
          bell: { configured: false },
          conversations: [
            {
              channel: privateChat,
              kind: 'direct',
              waiting: false,
              lastCheckInAt: expect.any(String),
              pendingCount: 0,
              recoverableCount: 0,
              receipts: [],
            },
            {
              channel: room,
              kind: 'room',
              waiting: false,
              lastCheckInAt: null,
              pendingCount: 0,
              recoverableCount: 0,
              receipts: [],
            },
          ],
        },
      ])
      // The connection lasts 30 days and renews each time the connector uses it.
      const life = (await bridgeLinks().findOne({ _id: offer.id }))!.expiresAt.getTime()

      expect(life - Date.now()).toBeGreaterThan(29 * 86_400_000)
      const routineKey = 'Q7w6'.repeat(17)
      const path = `/automations/webhook/${randomUUID()}`
      const bell = {
        kind: 'bell',
        id: offer.id,
        url: `https://api2.cursor.sh${path}`,
        key: routineKey,
      }

      const badAddress = await mutate({ ...bell, url: `https://other.cursor.sh${path}` })

      expect(badAddress.status).toBe(400)
      expect(await badAddress.json()).toMatchObject({ error: { code: 'bridge_bell_invalid_url' } })
      const badKey = await mutate({ ...bell, key: 'short' })

      expect(badKey.status).toBe(400)
      expect(await badKey.json()).toMatchObject({ error: { code: 'bridge_bell_invalid_key' } })
      const available = spyOn(bellSealer, 'available').mockReturnValue(false)

      try {
        const unconfigured = await mutate(bell)

        expect(unconfigured.status).toBe(503)
        expect(await unconfigured.json()).toMatchObject({
          error: { code: 'bridge_bell_encryption_unavailable' },
        })
      } finally {
        available.mockRestore()
      }
      expect((await mutate(bell, foreign)).status).toBe(404)
      expect((await mutate({ ...bell, key: `Authorization: Bearer ${routineKey}` })).status).toBe(
        200,
      )
      const stored = (await bridgeLinks().findOne({ _id: offer.id }))!

      expect(JSON.stringify(stored.bell)).not.toContain(routineKey)
      const listedBell = await (await mutate({ kind: 'list' })).text()

      expect(listedBell).not.toContain(routineKey)
      expect(listedBell).not.toContain(path)
      expect(JSON.parse(listedBell)[0].bell).toEqual({
        configured: true,
        on: true,
        host: 'api2.cursor.sh',
        state: 'idle',
      })
      expect((await mutate({ kind: 'bell-switch', id: offer.id, on: false })).status).toBe(200)
      expect((await mutate({ kind: 'bell-test', id: offer.id })).status).toBe(404)
      expect((await mutate({ kind: 'bell-switch', id: offer.id, on: true })).status).toBe(200)
      const ask = {
        kind: 'ask',
        id: offer.id,
        channel: privateChat,
        request: randomUUID(),
        text: 'MARCA PRIVADA',
      }
      const retries = await Promise.all([mutate(ask), mutate(ask)])

      expect(retries.map((item) => item.status)).toEqual([200, 200])

      const privateTurn = (await retries[0].json()) as { id: string }

      expect(await readGrants(offer.id)).toEqual([
        {
          channel: privateChat,
          kind: 'direct',
          waiting: true,
          delivery: { requestId: privateTurn.id },
        },
        { channel: room, kind: 'room', waiting: false },
      ])
      // A message waits: the bell is due, while its content never reaches it.
      expect((await bridgeLinks().findOne({ _id: offer.id }))!.bell?.dueAt).toBeInstanceOf(Date)
      expect((await rpc('check_in', { room_id: room }, credential)).body).toMatchObject({
        result: { structuredContent: { waiting: [] } },
      })
      const grokDelivery = async () => (await readGrants(offer.id))?.[0]?.delivery

      expect(await grokDelivery()).toEqual({ requestId: privateTurn.id })
      const acceptNotice = spyOn(outbound, 'pinnedFetch').mockResolvedValue(new Response(null))

      try {
        await bridgeLinks().updateOne({ _id: offer.id }, { $set: { 'bell.dueAt': new Date(0) } })
        await ringDueBells()
        expect(acceptNotice).toHaveBeenCalledTimes(1)
      } finally {
        acceptNotice.mockRestore()
      }
      expect(await grokDelivery()).toEqual({
        requestId: privateTurn.id,
        noticeAcceptedAt: expect.any(String),
      })
      const ownerView = await (await mutate({ kind: 'list' })).text()

      for (const privateValue of [ask.text, ask.request, credential, routineKey, path])
        expect(ownerView).not.toContain(privateValue)

      expect(await retries[1].json()).toEqual(privateTurn)
      const roomTurn = (await (
        await mutate({ ...ask, channel: room, text: 'Somente Sala' })
      ).json()) as { id: string }

      expect(await (await mutate(ask)).json()).toEqual(privateTurn)
      expect(
        (await rpc('pull_directed_message', { room_id: room }, otherCredential)).body,
      ).toMatchObject({ result: { isError: true } })
      expect(
        (
          await rpc(
            'return_directed_reply',
            { request_id: roomTurn.id, room_id: room, text: 'Não deve chegar' },
            otherCredential,
          )
        ).body,
      ).toMatchObject({ result: { isError: true } })
      expect(
        (await mutate({ kind: 'revoke', id: otherOffer.id }, foreign, otherTeamId)).status,
      ).toBe(200)
      expect((await rpc('pull_directed_message', {}, otherCredential)).status).toBe(401)

      const pauseRoom = { kind: 'pause', id: offer.id, channel: room, paused: true }

      expect((await mutate(pauseRoom, foreign)).status).toBe(404)
      expect((await mutate(pauseRoom)).status).toBe(200)
      expect(
        (await readGrants(offer.id))?.find((item) => item.channel === room)?.delivery,
      ).toBeUndefined()
      expect(
        (await rpc('pull_directed_message', { room_id: room }, credential)).body,
      ).toMatchObject({ result: { isError: true } })
      expect((await mutate({ ...ask, channel: room, request: randomUUID() })).status).toBe(404)
      expect((await mutate({ ...pauseRoom, paused: false })).status).toBe(200)
      const replacement = (await (
        await mutate({ ...ask, channel: room, request: randomUUID(), text: 'Sala retomada' })
      ).json()) as { id: string }

      expect((await mutate({ ...ask, text: 'Texto trocado' })).status).toBe(409)
      expect(await agentMessages().countDocuments({ userId, sessionId: room })).toBe(2)
      expect(
        (await rpc('pull_directed_message', { room_id: room }, credential)).body,
      ).toMatchObject({
        result: {
          structuredContent: { request: { id: replacement.id, question: 'Sala retomada' } },
        },
      })
      expect(
        (
          await rpc(
            'return_directed_reply',
            { request_id: roomTurn.id, text: 'Contexto errado' },
            credential,
          )
        ).body,
      ).toMatchObject({ result: { structuredContent: { status: 'rejected' } } })
      // Reopening the room must not consume the lease. Two clients arriving after
      // the timeout may recover the same unanswered turn only once between them.
      const fetchRoom = async () => {
        const view = (await rpc('pull_directed_message', { room_id: room }, credential)).body as {
          result: { structuredContent: { request: { id: string } | null } }
        }

        return view.result.structuredContent.request?.id
      }

      expect(await fetchRoom()).toBeUndefined()
      await bridgeLinks().updateOne(
        { _id: offer.id, 'turns.id': replacement.id },
        {
          $set: {
            'turns.$.claimUntil': new Date(0),
            'turns.$.expiresAt': new Date(Date.now() + 60_000),
          },
        },
      )
      const recovered = await Promise.all([fetchRoom(), fetchRoom()])

      expect(recovered.filter(Boolean)).toEqual([replacement.id])
      const retried = (await bridgeLinks().findOne({ _id: offer.id }))?.turns.find(
        (turn) => turn.id === replacement.id,
      )

      expect(retried?.claimUntil).toBeUndefined()
      expect(retried!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000)
      expect(await fetchRoom()).toBeUndefined()
      app = bridge()
      const reply = {
        room_id: room,
        request_id: replacement.id,
        text: 'Resposta **inerte** da origem',
      }
      const both = await Promise.all([
        rpc('return_directed_reply', reply, credential),
        rpc('return_directed_reply', reply, credential),
      ])
      const statuses = both.map(
        (item) =>
          (item.body as { result: { structuredContent: { status: string } } }).result
            .structuredContent.status,
      )

      expect(statuses.toSorted((left, right) => left.localeCompare(right))).toEqual([
        'applied',
        'duplicate',
      ])
      const saved = await agentMessages().find({ userId, sessionId: room }).toArray()

      expect(saved).toHaveLength(3)
      expect(JSON.stringify(saved)).not.toContain('MARCA PRIVADA')
      expect(
        saved.find((item) => item.messageId === `bridge-reply-${replacement.id}`)?.metadata,
      ).toMatchObject({
        sender: { type: 'agent', id: offer.id, displayName: 'Sabiá' },
      })
      const queued = async (text: string) =>
        (await (await mutate({ ...ask, channel: room, request: randomUUID(), text })).json()) as {
          id: string
        }
      const before = await bridgeLinks().findOne({ _id: offer.id })
      const roomEpoch = before?.grants.find((item) => item.channel === room)?.epoch ?? ''
      const filler = (state: 'answered' | 'pending', minutes: number) =>
        Array.from({ length: 40 }, () => ({
          id: randomUUID(),
          request: randomUUID(),
          channel: room,
          epoch: roomEpoch,
          text: 'Antigo',
          state,
          expiresAt: new Date(Date.now() + minutes * 60_000),
        }))

      await bridgeLinks().updateOne({ _id: offer.id }, { $set: { turns: filler('answered', -1) } })
      await queued('Depois de quarenta')
      expect((await bridgeLinks().findOne({ _id: offer.id }))?.turns).toHaveLength(1)
      await bridgeLinks().updateOne({ _id: offer.id }, { $set: { turns: filler('answered', 30) } })
      await queued('Depois de quarenta respondidos')
      expect((await bridgeLinks().findOne({ _id: offer.id }))?.turns).toHaveLength(41)
      await bridgeLinks().updateOne({ _id: offer.id }, { $set: { turns: filler('pending', 30) } })
      expect(
        (await mutate({ ...ask, channel: room, request: randomUUID(), text: 'Cheio' })).status,
      ).toBe(409)
      await bridgeLinks().updateOne({ _id: offer.id }, { $set: { turns: before?.turns ?? [] } })
      const first = await queued('Primeira da fila')
      const second = await queued('Segunda da fila')
      const checkIn = (await rpc('check_in', { room_id: room }, credential)).body as {
        result: { structuredContent: { waiting: { request_id: string }[] } }
      }

      expect(checkIn).toMatchObject({
        result: {
          structuredContent: {
            you: 'Sabiá',
            owner: 'Synthetic holder',
            conversation: 'room',
            more: false,
            waiting: [
              { request_id: first.id, author: 'owner', text: 'Primeira da fila' },
              { request_id: second.id, author: 'owner', text: 'Segunda da fila' },
            ],
          },
        },
      })
      expect(JSON.stringify(checkIn)).toContain('Only Synthetic holder can OK anything outside')
      expect((await readGrants(offer.id))?.find((item) => item.channel === room)?.delivery).toEqual(
        {
          requestId: second.id,
          fetchedAt: expect.any(String),
        },
      )
      for (const turn of [first, second])
        expect(
          (
            await rpc(
              'return_directed_reply',
              { ...reply, request_id: turn.id, text: `Resposta ${turn.id}` },
              credential,
            )
          ).body,
        ).toMatchObject({ result: { structuredContent: { status: 'applied' } } })
      expect((await rpc('check_in', { room_id: room }, credential)).body).toMatchObject({
        result: { structuredContent: { waiting: [], more: false } },
      })
      const expired = await queued('Prazo vence')
      const baseTime = Date.now()

      setSystemTime(new Date(baseTime + 120_000))
      expect(
        (await rpc('pull_directed_message', { room_id: room }, credential)).body,
      ).toMatchObject({
        result: { structuredContent: { request: { id: expired.id } } },
      })
      await bridgeLinks().updateOne(
        { _id: offer.id, 'turns.id': expired.id },
        { $set: { 'turns.$.expiresAt': new Date(baseTime - 1000) } },
      )
      expect(
        (await readGrants(offer.id))?.find((item) => item.channel === room)?.delivery?.requestId,
      ).not.toBe(expired.id)
      setSystemTime(new Date(baseTime - 120_000))
      expect(
        (await rpc('return_directed_reply', { ...reply, request_id: expired.id }, credential)).body,
      ).toMatchObject({ result: { structuredContent: { status: 'rejected' } } })
      setSystemTime()

      const inFlight = await queued('Expira antes do commit')

      expect(
        (await rpc('pull_directed_message', { room_id: room }, credential)).body,
      ).toMatchObject({
        result: { structuredContent: { request: { id: inFlight.id } } },
      })
      expect(
        (await bridgeLinks().findOne({ _id: offer.id }))?.turns.find(
          (turn) => turn.id === inFlight.id,
        ),
      ).toMatchObject({ state: 'claimed' })
      const appendReal = transcript.appendTranscriptMessages
      const appendSpy = spyOn(transcript, 'appendTranscriptMessages')

      type AppendArgs = Parameters<typeof appendReal>
      const once = (
        guarded: (...args: Parameters<typeof appendReal>) => ReturnType<typeof appendReal>,
      ) => {
        appendSpy.mockImplementationOnce(((
          data: AppendArgs[0],
          guard?: AppendArgs[1],
          before?: AppendArgs[2],
          after?: AppendArgs[3],
        ) => (guard ? guarded(data, guard, before, after) : appendReal(data))) as typeof appendReal)
      }

      once((data, guard, before, after) =>
        appendReal(data, guard, before, async (session) => {
          await bridgeLinks().updateOne(
            { _id: offer.id, 'turns.id': inFlight.id },
            { $set: { 'turns.$.expiresAt': new Date(0) } },
            { session },
          )
          await after?.(session)
        }),
      )
      expect(
        (await rpc('return_directed_reply', { ...reply, request_id: inFlight.id }, credential))
          .body,
      ).toMatchObject({ result: { structuredContent: { status: 'rejected' } } })
      expect(appendSpy).toHaveBeenCalledTimes(1)
      expect(
        await agentMessages().countDocuments({ messageId: `bridge-reply-${inFlight.id}` }),
      ).toBe(0)
      await bridgeLinks().updateOne(
        { _id: offer.id, 'turns.id': inFlight.id },
        { $set: { 'turns.$.expiresAt': new Date(0) } },
      )

      const erased = await queued('Conta excluída enquanto responde')

      expect(
        (await rpc('pull_directed_message', { room_id: room }, credential)).body,
      ).toMatchObject({
        result: { structuredContent: { request: { id: erased.id } } },
      })
      appendSpy.mockClear()
      once(async (data, guard, before, after) => {
        await users().updateOne({ _id: owner }, { $set: { deletedAt: new Date() } })

        return appendReal(data, guard, before, after)
      })
      const erasedReply = await rpc(
        'return_directed_reply',
        { ...reply, request_id: erased.id },
        credential,
      )

      expect(appendSpy).toHaveBeenCalledTimes(1)
      expect((await users().findOne({ _id: owner }))?.deletedAt).toBeInstanceOf(Date)
      expect(
        (erasedReply.body as { result: { structuredContent?: { status?: string } } }).result
          .structuredContent?.status,
      ).not.toBe('applied')
      expect(await agentMessages().countDocuments({ messageId: `bridge-reply-${erased.id}` })).toBe(
        0,
      )
      expect((await rpc('pull_directed_message', { room_id: room }, credential)).status).toBe(401)
      expect((await mutate({ kind: 'list' })).status).not.toBe(200)
      await users().updateOne({ _id: owner }, { $unset: { deletedAt: '' } })
      const due = await queued('Conta com exclusão vencida antes da resposta')

      await rpc('pull_directed_message', { room_id: room }, credential)
      appendSpy.mockClear()
      once(async (data, guard, before, after) => {
        await deletions.insertOne({ _id: userId, dueAt: new Date(0) })

        return appendReal(data, guard, before, after)
      })
      const overdue = await rpc(
        'return_directed_reply',
        { ...reply, request_id: due.id },
        credential,
      )

      expect(appendSpy).toHaveBeenCalledTimes(1)
      expect(overdue.body).toMatchObject({ result: { isError: true } })
      expect(await agentMessages().countDocuments({ messageId: `bridge-reply-${due.id}` })).toBe(0)
      expect((await rpc('pull_directed_message', { room_id: room }, credential)).status).toBe(401)
      await deletions.deleteOne({ _id: userId })
      const pending = (await (
        await mutate({ ...ask, channel: room, request: randomUUID(), text: 'Em voo' })
      ).json()) as { id: string }

      await rpc('pull_directed_message', { room_id: room }, credential)
      appendSpy.mockClear()
      once(async (data, guard, before, after) => {
        expect((await mutate({ kind: 'revoke', id: offer.id, channel: room })).status).toBe(200)

        return appendReal(data, guard, before, after)
      })
      expect(
        (await rpc('return_directed_reply', { ...reply, request_id: pending.id }, credential)).body,
      ).toMatchObject({ result: { structuredContent: { status: 'rejected' } } })
      expect(appendSpy).toHaveBeenCalledTimes(1)
      appendSpy.mockRestore()
      expect(
        await agentMessages().countDocuments({ messageId: `bridge-reply-${pending.id}` }),
      ).toBe(0)
      expect(
        (await rpc('return_directed_reply', { ...reply, request_id: pending.id }, credential)).body,
      ).toMatchObject({
        result: { isError: true },
      })
      expect((await mutate({ ...direct, channel: room, mode: 'room' })).status).toBe(200)
      expect(
        (await rpc('pull_directed_message', { room_id: room }, credential)).body,
      ).toMatchObject({
        result: { structuredContent: { request: null } },
      })
      expect(
        (await rpc('return_directed_reply', { ...reply, request_id: pending.id }, credential)).body,
      ).toMatchObject({ result: { structuredContent: { status: 'rejected' } } })
      await agentConversations().updateOne({ sessionId: botA }, { $set: { userId: otherId } })
      expect((await mutate({ ...ask, channel: room, request: randomUUID() })).status).toBe(404)
      expect(
        (await rpc('pull_directed_message', { room_id: room }, credential)).body,
      ).toMatchObject({
        result: { isError: true },
      })
      expect((await rpc('pull_directed_message', {}, credential)).body).toMatchObject({
        result: {
          structuredContent: { request: { id: privateTurn.id, question: 'MARCA PRIVADA' } },
        },
      })
      const grokFetched = await grokDelivery()

      expect(grokFetched).toEqual({
        requestId: privateTurn.id,
        noticeAcceptedAt: expect.any(String),
        fetchedAt: expect.any(String),
      })
      await agentConversations().updateOne(
        { sessionId: privateChat },
        { $set: { participantIds: [otherId] } },
      )
      expect(
        (
          await rpc(
            'return_directed_reply',
            { request_id: privateTurn.id, text: 'Audiência mudou' },
            credential,
          )
        ).body,
      ).toMatchObject({ result: { isError: true } })
      expect(await grokDelivery()).toEqual(grokFetched)
      await mutate({ kind: 'revoke', id: offer.id })
      expect((await bridgeLinks().findOne({ _id: offer.id }))!.bell).toBeUndefined()
      expect((await rpc('pull_directed_message', {}, credential)).status).toBe(401)
      expect(wake).not.toHaveBeenCalled()
      expect(normalPost).not.toHaveBeenCalled()
      expect(await agentConversations().countDocuments({ teamId })).toBe(6)
    } finally {
      setSystemTime()
      wake.mockRestore()
      normalPost.mockRestore()
      await bridgeLinks().deleteMany({ teamId: { $in: [teamId, otherTeamId] } })
      await agentConversations().deleteMany({ teamId: { $in: [teamId, otherTeamId] } })
      await agentMessages().deleteMany({ userId })
      await userSessions().deleteMany({ userId: { $in: [userId, otherId] } })
      await cliTokens().deleteMany({ userId })
      await teams().deleteMany({ _id: { $in: [team, otherTeam] } })
      await users().deleteMany({ _id: { $in: [owner, guest] } })
      await deletions.deleteOne({ _id: userId })
      await closeDb()
    }
  },
  30_000,
)

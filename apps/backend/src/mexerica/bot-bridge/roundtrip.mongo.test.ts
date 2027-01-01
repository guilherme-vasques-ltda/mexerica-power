// Local exercise of the official MCP client against the real bridge. No provider is contacted.
import { randomUUID } from 'node:crypto'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { Collection } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import * as outbound from '@/lib/net/safe-outbound'

import { messageSearchIndex } from '../search/store'
import { seedTeam, seedUser } from '../team-data/origin/fixtures'

import { ringDueBells } from './bell'
import { connector } from './connector'
import { externalBotProviders } from './providers'
import { createBotBridge, GROK_BRIDGE_PATH } from './routes'
import { bridgeLinks } from './store'

import type { list } from './channel'
import type { checkInView } from './connector'
import type { BridgeProvider } from './providers'
import type { requestReceipts } from './receipts'

process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY ??= '44'.repeat(32)

const app = new Hono().route(
  GROK_BRIDGE_PATH,
  createBotBridge({
    global: true,
    allowed: [],
    takeSlot: () => Promise.resolve('allowed' as const),
  }),
)

function ownerRequest(teamId: string, token: string) {
  return (op: { kind: string; [key: string]: unknown }) =>
    app.request(`${GROK_BRIDGE_PATH}/owner/${teamId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(op),
    })
}

function ownerSession(teamId: string, token: string) {
  const request = ownerRequest(teamId, token)

  return async <T>(op: { kind: string; [key: string]: unknown }) => {
    const result = await request(op)

    expect(result.status, `Owner operation ${op.kind}`).toBe(200)

    return (await result.json()) as T
  }
}

async function connect(provider: BridgeProvider, credential: string) {
  const byAddress = externalBotProviders[provider].privateAddress
  const path = byAddress ? `/k/${credential}/mcp` : '/mcp'
  const endpoint = new URL(`https://bridge.invalid${GROK_BRIDGE_PATH}${path}`)
  const client = new Client({ name: provider, version: '1.0.0' })

  await client.connect(
    new StreamableHTTPClientTransport(endpoint, {
      requestInit: byAddress ? {} : { headers: { Authorization: `Bearer ${credential}` } },
      fetch: (url, init) => Promise.resolve(app.request(String(url), init)),
    }),
  )
  const { tools } = await client.listTools()
  const names = tools.map(({ name }) => name)

  expect(names, `${provider} discovery`).toContain('check_in')
  expect(names, `${provider} discovery`).toContain('return_directed_reply')

  const callTool = (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args })
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await callTool(name, args)

    expect(result.isError, `${provider} ${name}`).not.toBe(true)

    return result.structuredContent
  }

  return {
    close: () => client.close(),
    ping: () => client.ping(),
    listTools: () => client.listTools(),
    checkIn: async (roomId?: string) =>
      (await call('check_in', roomId ? { room_id: roomId } : {})) as ReturnType<typeof checkInView>,
    checkInResult: () => callTool('check_in', {}),
    blockedRoom: async (roomId: string) =>
      (await callTool('check_in', { room_id: roomId })).isError,
    pull: (roomId?: string) => call('pull_directed_message', roomId ? { room_id: roomId } : {}),
    reply: (requestId: string, text: string) =>
      call('return_directed_reply', { request_id: requestId, text }),
  }
}

async function pair(
  owner: ReturnType<typeof ownerSession>,
  provider: BridgeProvider,
  channel: string,
) {
  const name = externalBotProviders[provider].label
  const invite = await owner<{ id: string; code: string }>({
    kind: 'invite',
    provider,
    name,
    account: 'Fixture',
  })
  const { credential } = await owner<{ credential: string }>({ kind: 'enroll', ...invite })
  const { id } = invite

  await owner({ kind: 'attach', id, channel, mode: 'direct' })
  if (provider === 'grok')
    await owner({ kind: 'bell', id, url: 'https://grok.com/r/fixture', key: randomUUID() })

  return {
    name,
    channel,
    id,
    credential,
    client: await connect(provider, credential),
    async reconnect() {
      this.client = await connect(provider, credential)
    },
  }
}

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'Grok Bot, Muse and Dots report contact, wake-ups and individual MCP turns under the authorized context',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
    const user = await seedUser(`${randomUUID()}@example.invalid`)
    const otherUser = await seedUser(`${randomUUID()}@example.invalid`)
    const team = await seedTeam(user, undefined, [otherUser])
    const userId = user.toHexString()
    const otherId = otherUser.toHexString()
    const teamId = team.toHexString()
    const notices: unknown[] = []
    let bellStatus: number | undefined = 200
    const webhook = spyOn(outbound, 'pinnedFetch').mockImplementation((_url, init) => {
      notices.push(JSON.parse(String(init?.body)))

      return bellStatus === undefined
        ? Promise.reject(new Error('simulated offline'))
        : Promise.resolve(new Response(null, { status: bellStatus }))
    })
    const bots: Awaited<ReturnType<typeof pair>>[] = []

    try {
      const token = await createUserSession(userId)
      const owner = ownerSession(teamId, token)
      const request = ownerRequest(teamId, token)
      const teammate = ownerRequest(teamId, await createUserSession(otherId))
      const now = new Date()
      const seedChannel = async (title: string) => {
        const channel = randomUUID()

        await agentConversations().insertOne({
          teamId,
          userId,
          sessionId: channel,
          title,
          firstMessage: '',
          createdAt: now,
          lastActiveAt: now,
          messageCount: 0,
          generalAccess: 'none',
          kind: 'channel',
        })

        return channel
      }

      for (const provider of ['grok', 'muse', 'dots'] as const) {
        bots.push(await pair(owner, provider, await seedChannel(provider)))
      }
      type Bot = Awaited<ReturnType<typeof pair>>
      const [grok, muse, dots] = bots as [Bot, Bot, Bot]
      const one = async (bot: Bot) =>
        (await owner<Awaited<ReturnType<typeof list>>>({ kind: 'list' })).find(
          (link) => link.id === bot.id,
        )!
      const grant = async (bot: Bot, channel = bot.channel) =>
        (await one(bot)).conversations.find((conversation) => conversation.channel === channel)!
      const ask = (bot: Bot, text: string, channel = bot.channel) =>
        owner<{ id: string }>({
          kind: 'ask',
          id: bot.id,
          channel,
          request: randomUUID(),
          text,
        })
      const receipts = (channel: string, ...requestIds: string[]) =>
        owner<Awaited<ReturnType<typeof requestReceipts>>>({
          kind: 'receipts',
          channel,
          requestIds,
        })
      const forceBell = () =>
        bridgeLinks().updateOne({ _id: grok.id }, { $set: { 'bell.dueAt': new Date(0) } })

      expect(await owner({ kind: 'capabilities' })).toMatchObject({
        delivery: 1,
        requestReceipts: 1,
      })
      for (const [status, outcome] of [
        [200, 'accepted'],
        [204, 'rejected'],
        [undefined, 'unreachable'],
      ] as const) {
        bellStatus = status
        expect(
          await owner<{ ok: true; status: 'scheduled' }>({ kind: 'bell-test', id: grok.id }),
        ).toEqual({
          ok: true,
          status: 'scheduled',
        })
        expect((await one(grok)).bell).toMatchObject({
          test: { status: 'scheduled', scheduledAt: expect.any(String) },
        })
        if (notices.length) {
          await ringDueBells([])
          expect((await one(grok)).bell).toMatchObject({ test: { status: 'scheduled' } })
        } else {
          expect(notices).toHaveLength(0)
          expect((await one(grok)).bell).not.toHaveProperty('notifiedAt')
        }
        await forceBell()
        await ringDueBells([])
        expect(notices.at(-1)).toEqual({ event: 'mexerica.message_waiting', waiting: 0 })
        expect((await one(grok)).bell).toMatchObject({
          test: { status: outcome, completedAt: expect.any(String) },
          ...(outcome !== 'accepted' && { testOnlyFailure: true }),
        })
        expect(await grant(grok)).toMatchObject({ pendingCount: 0, receipts: [] })
      }
      expect(notices).toHaveLength(3)
      await bridgeLinks().updateOne(
        { _id: grok.id },
        { $set: { 'bell.hour': { start: new Date(), count: 20 } } },
      )
      await owner({ kind: 'bell-test', id: grok.id })
      await forceBell()
      await ringDueBells([])
      expect(notices).toHaveLength(3)
      expect((await one(grok)).bell).toMatchObject({ test: { status: 'scheduled' } })
      await bridgeLinks().updateOne({ _id: grok.id }, { $set: { 'bell.hour.start': new Date(0) } })
      await forceBell()
      await ringDueBells([])
      expect(notices).toHaveLength(4)
      expect((await one(grok)).bell).toMatchObject({ test: { status: 'unreachable' } })
      notices.length = 0
      bellStatus = 200

      await bridgeLinks().updateOne({ _id: dots.id }, { $set: { seenAt: new Date(0) } })
      await dots.client.ping()
      await dots.client.listTools()
      expect(Date.parse((await one(dots)).seenAt!)).toBeGreaterThan(0)
      expect((await grant(dots)).lastCheckInAt).toBeNull()
      expect((await dots.client.checkIn()).waiting).toEqual([])
      expect((await grant(dots)).lastCheckInAt).toEqual(expect.any(String))

      const room = await seedChannel('Fixture Room')
      const separate = await seedChannel('Separate Room')

      for (const channel of [room, separate])
        await owner({ kind: 'attach', id: dots.id, channel, mode: 'room' })
      const expired = await ask(dots, 'Fixture expires', room)
      const privateView = await dots.client.checkIn()
      const roomId = privateView.pending_rooms?.[0]

      expect(privateView.waiting).toEqual([])
      expect(privateView.pending_rooms).toHaveLength(1)
      if (!roomId) throw new Error('Missing private room reference')
      expect(roomId).not.toBe(room)
      expect((await grant(dots, room)).lastCheckInAt).toBeNull()
      expect((await grant(dots, separate)).lastCheckInAt).toBeNull()
      expect(await dots.client.blockedRoom(randomUUID())).toBe(true)
      expect(await dots.client.pull(roomId)).toEqual({
        request: { id: expired.id, question: 'Fixture expires' },
      })
      expect((await grant(dots, room)).lastCheckInAt).toEqual(expect.any(String))
      expect((await grant(dots, separate)).lastCheckInAt).toBeNull()
      await bridgeLinks().updateOne(
        { _id: dots.id, 'turns.id': expired.id },
        { $set: { 'turns.$.expiresAt': new Date(0) } },
      )
      expect(await grant(dots, room)).toMatchObject({
        pendingCount: 0,
        receipts: [
          {
            linkId: dots.id,
            requestId: expired.id,
            state: 'expired',
            fetchedAt: expect.any(String),
          },
        ],
      })
      expect(await dots.client.pull(roomId)).toEqual({ request: null })
      const canceled = await ask(dots, 'Fixture canceled', room)

      expect(
        (await bridgeLinks().findOne({ _id: dots.id }))?.turns.some(
          (turn) => turn.id === expired.id,
        ),
      ).toBe(false)
      expect(await receipts(room, expired.id)).toMatchObject({
        receipts: [
          {
            requestId: expired.id,
            linkId: dots.id,
            state: 'expired',
            fetchedAt: expect.any(String),
          },
        ],
      })
      expect(await receipts(separate, expired.id)).toEqual({ receipts: [] })
      await agentMessages().updateOne(
        { userId, sessionId: room, messageId: `bridge-request-${expired.id}` },
        { $set: { moderationRemovedAt: new Date() } },
      )
      expect(await receipts(room, expired.id)).toEqual({ receipts: [] })
      expect(
        (await teammate({ kind: 'receipts', channel: room, requestIds: [expired.id] })).status,
      ).toBe(404)
      expect(
        (
          await request({
            kind: 'receipts',
            channel: room,
            requestIds: Array.from({ length: 101 }, () => randomUUID()),
          })
        ).status,
      ).toBe(400)
      await owner({ kind: 'pause', id: dots.id, channel: room, paused: true })
      expect(await dots.client.blockedRoom(roomId)).toBe(true)
      expect(await receipts(room, canceled.id)).toMatchObject({
        receipts: [{ requestId: canceled.id, state: 'canceled' }],
      })
      expect(await grant(dots, room)).toMatchObject({
        lastCheckInAt: null,
        pendingCount: 0,
        recoverableCount: 0,
      })
      await agentConversations().updateOne(
        { userId, sessionId: room },
        { $set: { participantIds: [otherId] } },
      )
      expect(
        (await request({ kind: 'receipts', channel: room, requestIds: [expired.id] })).status,
      ).toBe(404)
      expect(await grant(dots, room)).not.toHaveProperty('receipts')

      for (const round of [1, 2]) {
        // Queue all three first. A client that accidentally gets another Bot's mail must fail.
        const pending = []

        for (const bot of bots) {
          const { name, channel, id } = bot
          const text = `${name} turn ${String(round)}`
          const sendRequest = { kind: 'ask', id, channel, request: randomUUID(), text }
          const turn = await owner<{ id: string }>(sendRequest)

          expect(await owner<typeof turn>(sendRequest), `${text} send retry`).toEqual(turn)
          pending.push({ bot, text, requestId: turn.id })
        }

        // Run the actual Grok wake sweep without waiting for the interval between rings.
        if (round === 1) {
          bellStatus = undefined
          await forceBell()
          await ringDueBells([])
          const result = (await one(grok)).bell

          expect(result).toMatchObject({ failed: 'unreachable', test: { status: 'unreachable' } })
          expect(result).not.toHaveProperty('testOnlyFailure')
          expect(notices.at(-1)).toEqual({ event: 'mexerica.message_waiting', waiting: 1 })
          notices.length = 0
          bellStatus = 200
          await owner({ kind: 'bell-test', id: grok.id })
        }
        await forceBell()
        await ringDueBells([])
        expect(notices).toHaveLength(round)
        expect(notices.at(-1)).toEqual({ event: 'mexerica.message_waiting', waiting: 1 })

        for (const [i, { bot, text, requestId }] of pending.entries()) {
          const { name, id, channel } = bot
          const expected = [{ request_id: requestId, text, author: 'owner' as const }]
          let view = await bot.client.checkIn()

          expect(view, `${text} receipt`).toMatchObject({ you: name, conversation: 'direct' })
          expect(view.waiting, `${text} isolation`).toEqual(expected)
          const other = bots[(i + 1) % bots.length]!.client

          expect(await other.reply(requestId, 'Wrong Bot'), `${text} foreign reply`).toEqual({
            status: 'rejected',
          })
          if (round === 2) {
            // Drop the connection before answering. The next client must wait for the claim.
            await bot.client.close()
            await bot.reconnect()
            expect((await bot.client.checkIn()).waiting, `${text} active claim`).toEqual([])
            const ended = await bridgeLinks().updateOne(
              { _id: id },
              { $set: { 'turns.$[target].claimUntil': new Date(0) } },
              {
                arrayFilters: [{ 'target.id': requestId, 'target.claimUntil': { $type: 'date' } }],
              },
            )

            expect(ended.modifiedCount, `${text} claim expiry`).toBe(1)
            view = await bot.client.checkIn()
            expect(view.waiting, `${text} recovery`).toEqual(expected)
          }

          const job = view.waiting[0]!
          const answer = `Received ${job.text}`
          const send = () => bot.client.reply(job.request_id, answer)

          expect(await send(), `${text} reply`).toEqual({ status: 'applied' })
          expect(await send(), `${text} reply retry`).toEqual({ status: 'duplicate' })
          expect((await bot.client.checkIn()).waiting, `${text} drained`).toEqual([])
          const messages = await agentMessages()
            .find({ userId, sessionId: channel })
            .sort({ index: 1 })
            .toArray()

          expect(messages, `${text} transcript length`).toHaveLength(2 * round)
          expect(messages.at(-1), `${text} routed reply`).toMatchObject({
            messageId: `bridge-reply-${requestId}`,
            parts: [{ type: 'text', text: answer }],
            metadata: {
              sender: { type: 'agent', id, displayName: name },
              replyTo: { id: `bridge-request-${requestId}`, text },
            },
          })
        }

        const links = await owner<Awaited<ReturnType<typeof list>>>({ kind: 'list' })

        for (const { bot, text, requestId } of pending) {
          const link = links.find(({ id }) => id === bot.id)

          expect(link?.conversations[0], `${text} delivery report`).toMatchObject({
            channel: bot.channel,
            kind: 'direct',
            waiting: false,
            pendingCount: 0,
            recoverableCount: 0,
            delivery: {
              requestId,
              ...(link?.wake === 'bell' && { noticeAcceptedAt: expect.any(String) }),
              fetchedAt: expect.any(String),
              answeredAt: expect.any(String),
            },
          })
        }
      }

      const first = await ask(muse, 'First fixture question')
      const second = await ask(muse, 'Second fixture question')

      expect((await muse.client.checkIn()).waiting.map((turn) => turn.request_id)).toEqual([
        first.id,
        second.id,
      ])
      const pickup = (await grant(muse)).receipts?.find(
        (item) => item.requestId === first.id,
      )?.fetchedAt

      const lastCheckInAt = (await grant(muse)).lastCheckInAt

      expect(pickup).toEqual(expect.any(String))
      expect(await muse.client.reply(second.id, 'Second reply')).toEqual({ status: 'applied' })
      expect((await grant(muse)).lastCheckInAt).toEqual(lastCheckInAt)
      await bridgeLinks().updateOne(
        { _id: muse.id, 'turns.id': first.id },
        { $set: { 'turns.$.claimUntil': new Date(0) } },
      )
      const partial = await grant(muse)

      expect(partial).toMatchObject({
        pendingCount: 1,
        recoverableCount: 1,
        waiting: true,
        delivery: { requestId: second.id },
      })
      expect(partial.receipts?.find((item) => item.requestId === first.id)).toMatchObject({
        state: 'recoverable',
        attempt: 1,
        fetchedAt: pickup,
      })
      expect(partial.receipts?.find((item) => item.requestId === second.id)).toMatchObject({
        state: 'answered',
        answeredAt: expect.any(String),
      })
      expect(await muse.client.pull()).toEqual({
        request: { id: first.id, question: 'First fixture question' },
      })
      expect(await muse.client.pull()).toEqual({ request: null })
      expect(await grant(muse)).toMatchObject({
        pendingCount: 1,
        recoverableCount: 0,
        waiting: false,
      })
      expect(await muse.client.reply(first.id, 'First reply')).toEqual({ status: 'applied' })
      expect(await muse.client.reply(first.id, 'First reply')).toEqual({ status: 'duplicate' })
      expect(await muse.client.reply(first.id, 'A different reply')).toEqual({ status: 'conflict' })
      expect((await receipts(muse.channel, first.id, second.id)).receipts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            requestId: first.id,
            linkId: muse.id,
            state: 'answered',
            attempt: 2,
            fetchedAt: pickup,
          }),
          expect.objectContaining({
            requestId: second.id,
            linkId: muse.id,
            state: 'answered',
            attempt: 1,
          }),
        ]),
      )
      expect(JSON.stringify(await receipts(muse.channel, first.id, second.id))).not.toContain(
        'fixture question',
      )
      const late = await ask(muse, 'Available to recover while a late answer arrives')

      expect((await muse.client.checkIn()).waiting.map((turn) => turn.request_id)).toEqual([
        late.id,
      ])
      const previousCheckIn = (await grant(muse)).lastCheckInAt

      await bridgeLinks().updateOne(
        { _id: muse.id, 'turns.id': late.id },
        { $set: { 'turns.$.claimUntil': new Date(0) } },
      )
      const next = await ask(muse, 'A new question next to the recovery')
      const failedReceipt = spyOn(Collection.prototype, 'bulkWrite').mockRejectedValueOnce(
        new Error('Fixture unavailable'),
      )

      try {
        expect((await muse.client.checkInResult()).isError).toBe(true)
      } finally {
        failedReceipt.mockRestore()
      }
      const rolledBack = await grant(muse)

      expect(rolledBack).toMatchObject({
        lastCheckInAt: previousCheckIn,
        pendingCount: 2,
        recoverableCount: 1,
      })
      expect(rolledBack.receipts?.find((item) => item.requestId === late.id)).toMatchObject({
        state: 'recoverable',
        attempt: 1,
      })
      const pending = rolledBack.receipts?.find((item) => item.requestId === next.id)

      expect(pending).toMatchObject({ state: 'pending' })
      expect(pending).not.toHaveProperty('fetchedAt')
      const [batch, lateAnswer] = await Promise.all([
        muse.client.checkIn(),
        muse.client.reply(late.id, 'Late fixture answer'),
      ])

      expect(lateAnswer).toEqual({ status: 'applied' })
      expect(batch.waiting.map((turn) => turn.request_id)).toContain(next.id)
      expect((await receipts(muse.channel, next.id)).receipts).toMatchObject([
        { requestId: next.id, state: 'claimed', attempt: 1, fetchedAt: expect.any(String) },
      ])

      const checkInBeforeSchedule = (await grant(dots)).lastCheckInAt
      const defaultSchedule = {
        kind: 'schedule',
        id: dots.id,
        from: 9,
        to: 17,
        timeZone: 'America/Sao_Paulo',
      }

      expect(checkInBeforeSchedule).toEqual(expect.any(String))
      await owner(defaultSchedule)
      expect(await one(dots)).not.toHaveProperty('scheduleChangedAt')
      const changedSchedule = { ...defaultSchedule, from: 10 }

      await owner(changedSchedule)
      expect((await one(dots)).scheduleChangedAt).toEqual(expect.any(String))
      const oldScheduleDate = new Date('2000-01-01T00:00:00.000Z')

      await bridgeLinks().updateOne(
        { _id: dots.id },
        { $set: { scheduleChangedAt: oldScheduleDate } },
      )
      await owner(changedSchedule)
      expect((await one(dots)).scheduleChangedAt).toBe(oldScheduleDate.toISOString())
      await owner({ ...changedSchedule, timeZone: 'Europe/Paris' })
      expect((await one(dots)).scheduleChangedAt).not.toBe(oldScheduleDate.toISOString())
      expect((await grant(dots)).lastCheckInAt).toBe(checkInBeforeSchedule)

      const afterRotate = await ask(dots, 'Still available after credential rotation')
      const stale = await connector(dots.credential, undefined, {
        global: true,
        allowed: [],
        disabledTeams: [],
      })
      const { credential } = await owner<{ credential: string }>({ kind: 'rotate', id: dots.id })

      if (!stale) throw new Error('Fixture could not authenticate')
      await expect(stale.checkIn()).rejects.toThrow()
      await expect(dots.client.ping()).rejects.toThrow()
      expect((await grant(dots)).lastCheckInAt).toBeNull()
      expect((await receipts(dots.channel, afterRotate.id)).receipts).toMatchObject([
        { requestId: afterRotate.id, state: 'pending' },
      ])
      await dots.client.close()
      dots.client = await connect('dots', credential)
      expect((await grant(dots)).lastCheckInAt).toBeNull()
      expect(await dots.client.pull()).toEqual({
        request: { id: afterRotate.id, question: 'Still available after credential rotation' },
      })
      expect(await dots.client.pull()).toEqual({ request: null })
      expect((await grant(dots)).lastCheckInAt).toEqual(expect.any(String))
    } finally {
      webhook.mockRestore()
      await Promise.all(bots.map((bot) => bot.client.close()))
      await bridgeLinks().deleteMany({ teamId })
      await agentConversations().deleteMany({ teamId })
      await agentMessages().deleteMany({ userId })
      await messageSearchIndex().deleteMany({ teamId })
      await userSessions().deleteMany({ userId: { $in: [userId, otherId] } })
      await teams().deleteOne({ _id: team })
      await users().deleteMany({ _id: { $in: [user, otherUser] } })
      await closeDb()
    }
  },
  90_000,
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a Grok request rolls back if its notice cannot be scheduled and retries with the same request ID',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
    const user = await seedUser(`${randomUUID()}@example.invalid`)
    const team = await seedTeam(user)
    const userId = user.toHexString()
    const teamId = team.toHexString()
    const channel = randomUUID()
    const conversation = { userId, sessionId: channel }
    const webhook = spyOn(outbound, 'pinnedFetch').mockResolvedValue(
      new Response(null, { status: 200 }),
    )
    let grok: Awaited<ReturnType<typeof pair>> | undefined

    try {
      const token = await createUserSession(userId)
      const owner = ownerSession(teamId, token)
      const now = new Date()

      await agentConversations().insertOne({
        ...conversation,
        teamId,
        title: 'Grok',
        firstMessage: '',
        createdAt: now,
        lastActiveAt: now,
        messageCount: 0,
        generalAccess: 'none',
        kind: 'channel',
      })
      grok = await pair(owner, 'grok', channel)
      const link = { _id: grok.id }
      const links = bridgeLinks()

      // Existing Grok links may predate the provider field.
      await links.updateOne(link, { $unset: { provider: '' } })
      const ask = {
        kind: 'ask',
        id: grok.id,
        channel,
        request: randomUUID(),
        text: 'Does my request survive a scheduling failure?',
      }
      const update = Object.getOwnPropertyDescriptor(Collection.prototype, 'updateOne')!
        .value as Collection['updateOne']
      const failing = spyOn(Collection.prototype, 'updateOne').mockImplementation(function (
        this: Collection,
        ...args: Parameters<typeof update>
      ) {
        const [, pipeline] = args

        if (
          this.collectionName === links.collectionName &&
          Array.isArray(pipeline) &&
          pipeline.some((stage) => stage.$set?.['bell.dueAt'])
        )
          return Promise.reject(new Error('Scheduling unavailable'))

        return update.apply(this, args)
      })

      try {
        const failed = await ownerRequest(teamId, token)(ask)

        expect(failed.status).toBe(503)
      } finally {
        failing.mockRestore()
      }
      const rolledBack = await links.findOne(link)

      expect(rolledBack?.turns).toEqual([])
      expect(rolledBack?.bell?.dueAt).toBeUndefined()
      expect(await agentMessages().countDocuments(conversation)).toBe(0)
      expect((await agentConversations().findOne(conversation))?.messageCount).toBe(0)
      expect(await ringDueBells([], 1)).toBe(0)
      expect(webhook).not.toHaveBeenCalled()

      const retried = await owner<{ id: string }>(ask)
      const scheduled = await links.findOne(link)

      expect(scheduled?.turns).toMatchObject([{ id: retried.id, request: ask.request }])
      expect(scheduled?.bell?.dueAt).toBeInstanceOf(Date)
      expect(await agentMessages().countDocuments(conversation)).toBe(1)
      expect(await owner<typeof retried>(ask)).toEqual(retried)
      expect(webhook).not.toHaveBeenCalled()
      await ringDueBells([], 1)
      expect(webhook).toHaveBeenCalledTimes(1)
      expect(JSON.parse(String(webhook.mock.calls[0]?.[1]?.body))).toEqual({
        event: 'mexerica.message_waiting',
        waiting: 1,
      })
    } finally {
      webhook.mockRestore()
      await grok?.client.close()
      await bridgeLinks().deleteMany({ teamId })
      await agentConversations().deleteMany({ teamId })
      await agentMessages().deleteMany({ userId })
      await messageSearchIndex().deleteMany({ teamId })
      await userSessions().deleteMany({ userId })
      await teams().deleteOne({ _id: team })
      await users().deleteOne({ _id: user })
      await closeDb()
    }
  },
  90_000,
)

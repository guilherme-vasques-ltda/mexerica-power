// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { grokBridgeScopes } from '@/config/bot-bridge'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import * as outbound from '@/lib/net/safe-outbound'

import { ringDueBells } from './bell'
import { createBotBridge } from './routes'
import { bridgeLinks } from './store'
import { startBridgeSweeps } from './sweeps'

import type { AgentConversation } from '@/lib/agent/db/shared'

process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY ??= '44'.repeat(32)

const production = { nodeEnv: 'production', localStack: false, server: { listenHost: undefined } }

type McpResult = {
  isError?: boolean
  structuredContent?: {
    pending_rooms?: string[]
    waiting?: { request_id: string }[]
    status?: string
  }
}

test('bridge startup fails before scheduling sweeps when it cannot revoke blocked links', async () => {
  const timer = spyOn(globalThis, 'setInterval')

  try {
    await expect(
      startBridgeSweeps({
        global: true,
        allowed: [],
        disabledTeams: [new ObjectId().toHexString()],
      }),
    ).rejects.toThrow('Database not connected')
    expect(timer).not.toHaveBeenCalled()
  } finally {
    timer.mockRestore()
  }
})

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a blocked team must reconnect and grant its room again while another team keeps its delivery',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
    const owner = new ObjectId()
    const team = new ObjectId()
    const other = new ObjectId()
    const userId = owner.toHexString()
    const wrongHolder = new ObjectId().toHexString()
    const teamId = team.toHexString()
    const otherId = other.toHexString()
    const teamIds = { $in: [teamId, otherId] }
    const now = new Date()
    const direct = randomUUID()
    const room = randomUUID()
    const otherDirect = randomUUID()
    const channel = (sessionId: string, teamId: string): AgentConversation => ({
      teamId,
      userId,
      sessionId,
      title: 'Synthetic conversation',
      firstMessage: '',
      kind: 'channel',
      createdAt: now,
      lastActiveAt: now,
      messageCount: 0,
      generalAccess: 'none',
    })
    const fetch = spyOn(outbound, 'pinnedFetch').mockImplementation(async () => new Response(null))
    const takeSlot = async () => 'allowed' as const
    const app = (options = grokBridgeScopes(production)) =>
      createBotBridge({ ...options, prefix: '', takeSlot })
    let server = app()

    try {
      await users().insertOne({
        _id: owner,
        name: 'Synthetic holder',
        username: userId,
        email: `${userId}@example.invalid`,
        language: 'pt-BR',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      await teams().insertMany(
        [team, other].map((_id) => ({
          _id,
          name: 'Synthetic team',
          avatarUrl: '',
          ownerID: owner,
          contactEmails: [],
          createdAt: now,
          updatedAt: now,
          members: [{ userId: owner, joinedAt: now, role: 'ADMINISTRATOR' as const }],
        })),
      )
      await agentConversations().insertMany([
        channel(direct, teamId),
        channel(room, teamId),
        channel(otherDirect, otherId),
      ])
      const token = await createUserSession(userId)
      const mutate = (body: unknown, target = teamId) =>
        server.request(`/owner/${target}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      const rpc = async (
        credential: string,
        name: string,
        args: object = {},
        fromAddress = false,
      ) => {
        const response = await server.request(fromAddress ? `/k/${credential}/mcp` : '/mcp', {
          method: 'POST',
          headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        })

        return {
          status: response.status,
          result: response.ok ? ((await response.json()) as { result: McpResult }).result : null,
        }
      }
      const invite = async (target = teamId, provider = 'grok') => {
        const response = await mutate(
          { kind: 'invite', name: 'Synthetic', account: 'Synthetic', provider },
          target,
        )

        expect(response.status).toBe(200)

        return (await response.json()) as { id: string; code: string }
      }
      const link = async (target = teamId, provider = 'grok') => {
        const offer = await invite(target, provider)
        const enrolled = await mutate({ kind: 'enroll', ...offer }, target)

        expect(enrolled.status).toBe(200)
        const { credential } = (await enrolled.json()) as { credential: string }

        return { id: offer.id, credential }
      }
      const attach = async (
        id: string,
        channel: string,
        mode: 'direct' | 'room',
        target = teamId,
      ) => {
        expect((await mutate({ kind: 'attach', id, channel, mode }, target)).status).toBe(200)
      }
      const ask = async (id: string, channel: string, text: string, target = teamId) => {
        const response = await mutate(
          { kind: 'ask', id, channel, request: randomUUID(), text },
          target,
        )

        expect(response.status).toBe(200)

        return ((await response.json()) as { id: string }).id
      }
      const read = (id: string) => bridgeLinks().findOne({ _id: id })
      const pendingInvite = await invite()
      const old = await link()
      const byAddress = await link(teamId, 'dots')
      const untouchedInvite = await invite(otherId)
      const untouched = await link(otherId)

      await attach(old.id, direct, 'direct')
      await attach(old.id, room, 'room')
      await attach(untouched.id, otherDirect, 'direct', otherId)
      const routine = { kind: 'bell', url: 'https://grok.com/r/fixture', key: 'fixture'.repeat(8) }

      expect((await mutate({ ...routine, id: old.id })).status).toBe(200)
      expect((await mutate({ ...routine, id: untouched.id }, otherId)).status).toBe(200)
      expect((await rpc(byAddress.credential, 'check_in', {}, true)).status).toBe(200)
      const completed = await ask(old.id, direct, 'Historical question')
      const claimed = await ask(old.id, room, 'Reserved room request')

      const initial = await rpc(old.credential, 'check_in')
      const [oldRoom] = initial.result?.structuredContent?.pending_rooms ?? []

      expect(oldRoom).toEqual(expect.any(String))

      expect(initial.result?.structuredContent?.waiting).toMatchObject([{ request_id: completed }])
      expect(
        (
          await rpc(old.credential, 'return_directed_reply', {
            request_id: completed,
            text: 'Historical answer',
          })
        ).result?.structuredContent?.status,
      ).toBe('applied')
      expect(
        (await rpc(old.credential, 'check_in', { room_id: oldRoom })).result?.structuredContent
          ?.waiting,
      ).toMatchObject([{ request_id: claimed }])
      const pending = await ask(old.id, room, 'Pending room request')
      const divergentOrigin = await ask(old.id, room, 'Different message origin')
      const divergentReceipt = await ask(old.id, room, 'Receipt for another link')
      const removed = await ask(old.id, room, 'Removed before the block')
      const expired = await ask(old.id, room, 'Expired before the block')
      const unaffected = await ask(untouched.id, otherDirect, 'Other team request', otherId)

      await bridgeLinks().updateOne(
        { _id: old.id, 'turns.id': expired },
        { $set: { 'turns.$.expiresAt': new Date(0) } },
      )
      const oldDoc = await read(old.id)
      const untouchedDoc = await read(untouched.id)
      const messageFilter = (requestId: string, holder = userId) => ({
        userId: holder,
        messageId: `bridge-request-${requestId}`,
      })
      const receiptState = async (requestId: string, holder = userId) =>
        (
          await agentMessages()
            .aggregate<{ externalBotReceipt?: { state: string } }>([
              { $match: messageFilter(requestId, holder) },
              { $project: { 'externalBotReceipt.state': 1 } },
            ])
            .next()
        )?.externalBotReceipt?.state

      for (const binding of [oldDoc, untouchedDoc]) {
        if (!binding) throw new Error('Missing fixture link')
        for (const turn of binding.turns) {
          const externalBotReceipt = {
            linkId: binding._id,
            epoch: turn.epoch,
            state: turn.state,
            expiresAt: turn.expiresAt,
          }

          await agentMessages().updateOne(
            { ...messageFilter(turn.id), sessionId: turn.channel },
            { $set: { externalBotReceipt } },
          )
          if (turn.id === claimed) {
            const sameIdDifferentHolder = {
              ...messageFilter(turn.id, wrongHolder),
              sessionId: turn.channel,
              index: 0,
              role: 'user' as const,
              parts: [],
              createdAt: now,
              updatedAt: now,
              externalBotReceipt,
            }

            await agentMessages().insertOne(sameIdDifferentHolder)
          }
        }
      }
      const receiptFromAnotherLink = randomUUID()

      await agentMessages().updateOne(messageFilter(pending), {
        $unset: { externalBotReceipt: '' },
      })
      await agentMessages().updateOne(messageFilter(divergentOrigin), {
        $unset: { externalBotReceipt: '' },
        $set: { 'metadata.source': 'agent.thread' },
      })
      await agentMessages().updateOne(messageFilter(divergentReceipt), {
        $set: { 'externalBotReceipt.linkId': receiptFromAnotherLink },
      })
      await agentMessages().deleteOne(messageFilter(removed))

      expect(oldDoc).toMatchObject({
        bell: { dueAt: expect.any(Date) },
        turns: [
          { id: completed, state: 'answered' },
          { id: claimed, state: 'claimed', claimUntil: expect.any(Date) },
          { id: pending, state: 'pending' },
          { id: divergentOrigin, state: 'pending' },
          { id: divergentReceipt, state: 'pending' },
          { id: removed, state: 'pending' },
          { id: expired, state: 'pending', expiresAt: new Date(0) },
        ],
      })

      const pilot = grokBridgeScopes(production, 'true', `${otherId}:${userId}`)
      const off = grokBridgeScopes(production, 'false')

      for (const configuration of [pilot, off]) {
        const stop = await startBridgeSweeps(configuration)

        stop()
        server = app(configuration)
        expect((await mutate({ kind: 'list' })).status).toBe(404)
        expect(await read(old.id)).toEqual(oldDoc)
      }

      const blockedWhileOff = grokBridgeScopes(production, 'false', '', teamId)
      const stopWhileOff = await startBridgeSweeps(blockedWhileOff)

      stopWhileOff()
      const revoked = (await read(old.id))!
      const withdrawn = (await read(pendingInvite.id))!

      expect(revoked).toMatchObject({
        revoked: true,
        grants: [],
        turns: [
          { id: completed, state: 'answered' },
          { id: claimed, state: 'canceled' },
          { id: pending, state: 'canceled' },
          { id: divergentOrigin, state: 'canceled' },
          { id: divergentReceipt, state: 'canceled' },
          { id: removed, state: 'canceled' },
          { id: expired, state: 'pending', expiresAt: new Date(0) },
        ],
      })
      expect(revoked.bearer).toBeUndefined()
      expect(revoked.bell).toBeUndefined()
      expect(revoked.turns[1]?.claimUntil).toBeUndefined()
      expect(withdrawn.revoked).toBe(true)
      expect(withdrawn.invite).toBeUndefined()
      const blocked = grokBridgeScopes(production, 'true', '', teamId)
      const stopBlocked = await startBridgeSweeps(blocked)

      stopBlocked()
      server = app(blocked)
      expect((await mutate({ kind: 'list' })).status).toBe(404)
      expect((await rpc(old.credential, 'check_in')).status).toBe(401)
      expect(await read(old.id)).toEqual(revoked)
      expect(await read(pendingInvite.id)).toEqual(withdrawn)
      expect(await read(untouched.id)).toEqual(untouchedDoc)
      expect(await receiptState(completed)).toBe('answered')
      expect(await receiptState(claimed)).toBe('canceled')
      expect(await receiptState(pending)).toBe('canceled')
      expect(await receiptState(divergentOrigin)).toBeUndefined()
      expect(await receiptState(divergentReceipt)).toBe('pending')
      expect(await agentMessages().findOne(messageFilter(removed))).toBeNull()
      expect(await receiptState(expired)).toBe('pending')
      expect(await receiptState(claimed, wrongHolder)).toBe('claimed')
      expect(await receiptState(unaffected)).toBe('pending')

      server = app()
      expect(await (await mutate({ kind: 'list' })).json()).toEqual([])
      expect((await mutate({ kind: 'enroll', ...pendingInvite })).status).toBe(404)
      expect((await mutate({ kind: 'rotate', id: old.id })).status).toBe(404)
      expect((await rpc(old.credential, 'check_in', { room_id: oldRoom })).status).toBe(401)
      expect(
        (
          await rpc(old.credential, 'return_directed_reply', {
            room_id: oldRoom,
            request_id: claimed,
            text: 'Late answer',
          })
        ).status,
      ).toBe(401)
      expect((await rpc(byAddress.credential, 'check_in', {}, true)).status).toBe(401)
      await agentMessages().updateMany(
        {
          userId,
          sessionId: room,
          messageId: { $in: [messageFilter(claimed).messageId, messageFilter(pending).messageId] },
        },
        { $set: { 'externalBotReceipt.expiresAt': new Date(0) } },
      )
      await bridgeLinks().deleteOne({ _id: old.id, teamId })
      expect(await receiptState(claimed)).toBe('canceled')
      expect(await receiptState(pending)).toBe('canceled')
      const capabilities = (await (await mutate({ kind: 'capabilities' })).json()) as {
        requestReceipts?: number
      }

      if (capabilities.requestReceipts === 1) {
        const history = await mutate({
          kind: 'receipts',
          channel: room,
          requestIds: [claimed, pending, expired],
        })

        expect(history.status).toBe(200)
        expect(await history.json()).toMatchObject({
          receipts: expect.arrayContaining([
            expect.objectContaining({ requestId: claimed, state: 'canceled' }),
            expect.objectContaining({ requestId: pending, state: 'canceled' }),
            expect.objectContaining({ requestId: expired, state: 'expired' }),
          ]),
        })
      }

      expect(await ringDueBells()).toBe(1)
      expect(fetch).toHaveBeenCalledTimes(1)
      expect((await read(untouched.id))?.turns[0]?.noticeAcceptedAt).toBeInstanceOf(Date)
      expect(
        (await rpc(untouched.credential, 'check_in')).result?.structuredContent?.waiting,
      ).toMatchObject([{ request_id: unaffected }])
      expect((await mutate({ kind: 'enroll', ...untouchedInvite }, otherId)).status).toBe(200)

      const fresh = await link()

      expect((await rpc(fresh.credential, 'check_in', { room_id: room })).result?.isError).toBe(
        true,
      )
      await attach(fresh.id, room, 'room')
      expect((await rpc(fresh.credential, 'check_in', { room_id: oldRoom })).result?.isError).toBe(
        true,
      )
      expect(
        (await rpc(fresh.credential, 'check_in', { room_id: room })).result?.structuredContent
          ?.waiting,
      ).toEqual([])
      const next = await ask(fresh.id, room, 'New room request')
      const [newRoom] =
        (await rpc(fresh.credential, 'check_in')).result?.structuredContent?.pending_rooms ?? []

      expect(newRoom).not.toBe(oldRoom)
      const freshRoom = await rpc(fresh.credential, 'check_in', { room_id: newRoom })

      expect(freshRoom.result?.structuredContent?.waiting).toMatchObject([{ request_id: next }])
      expect(
        (await rpc(fresh.credential, 'check_in', { room_id: newRoom })).result?.structuredContent
          ?.waiting,
      ).toEqual([])
      expect(await agentConversations().findOne({ teamId, sessionId: direct })).toMatchObject({
        externalBotDirectLink: old.id,
      })
      expect(await agentConversations().findOne({ teamId, sessionId: room })).toMatchObject({
        externalBotPrivateRoom: true,
      })
      expect(await agentMessages().distinct('messageId', { userId, sessionId: direct })).toEqual(
        expect.arrayContaining([`bridge-request-${completed}`, `bridge-reply-${completed}`]),
      )
      expect(await agentMessages().distinct('messageId', { userId, sessionId: room })).toEqual(
        expect.arrayContaining([
          `bridge-request-${claimed}`,
          `bridge-request-${pending}`,
          `bridge-request-${next}`,
        ]),
      )
    } finally {
      fetch.mockRestore()
      await bridgeLinks().deleteMany({ teamId: teamIds })
      await agentMessages().deleteMany({ userId: { $in: [userId, wrongHolder] } })
      await agentConversations().deleteMany({ teamId: teamIds })
      await userSessions().deleteMany({ userId })
      await teams().deleteMany({ _id: { $in: [team, other] } })
      await users().deleteOne({ _id: owner })
      await closeDb()
    }
  },
  30_000,
)

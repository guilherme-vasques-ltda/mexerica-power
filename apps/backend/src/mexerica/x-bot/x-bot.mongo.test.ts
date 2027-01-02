// The @mexericabot stores against a real server: the refresh lock, one answer per mention and the
// check that the save reached the conversation. Runs when TEST_MONGODB_URI is set, with MONGODB_URI
// pointing at the same server.
import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { sessionSealKeys } from '../whatsapp/session-crypto'
import { sealTokens } from './bot-access'
import { ackRows, mongoAckStore, savedInConversation } from './live'
import { mongoXLinkStore, xLinks } from './links'
import { botTokens, mongoBotTokenStore } from './token-store'

import type { AckRow } from './acks'

const OWNER = new ObjectId().toHexString()
const STRANGER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const SESSION = `x-bot-${new ObjectId().toHexString()}`
const POST = '1870000000000000001'
const T0 = new Date()
const keys = sessionSealKeys(randomBytes(32).toString('hex'), undefined, 'K', 'xbot')

const row = (id: string, userId = OWNER): AckRow => ({
  _id: id,
  userId,
  teamId: TEAM,
  sessionId: SESSION,
  postId: POST,
  xUserId: 'X-ANA',
  replyText: 'salva isso',
  quota: [],
  status: 'pending',
  createdAt: T0,
  updatedAt: T0,
  expiresAt: new Date(T0.getTime() + 60_000),
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('the @mexericabot stores on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await seedActiveTeam(TEAM, OWNER)
    await botTokens().deleteMany({})
    await ackRows().deleteMany({ teamId: TEAM })
    await xLinks().deleteMany({ _id: { $in: [OWNER, STRANGER] } })
  })

  afterAll(async () => {
    await botTokens().deleteMany({})
    await ackRows().deleteMany({ teamId: TEAM })
    await xLinks().deleteMany({ _id: { $in: [OWNER, STRANGER] } })
    await agentMessages().deleteMany({ sessionId: SESSION })
    await agentConversations().deleteMany({ sessionId: SESSION })
    await removeTestTeam(TEAM)
    await closeDb()
  })

  test('one process at a time refreshes, and a stale write never lands', async () => {
    const store = mongoBotTokenStore()

    await store.connect({
      ...sealTokens(keys, { accessToken: 'a1', refreshToken: 'r1', expiresAt: T0.getTime() }),
      botUserId: '42',
      username: 'mexericabot',
      status: 'connected',
      connectedAt: T0,
      connectedBy: OWNER,
      updatedAt: T0,
    })
    const { version } = (await store.read())!
    const until = new Date(T0.getTime() + 30_000)

    expect(await store.claimRefresh(version, 'p1', until, T0)).toBe(true)
    expect(await store.claimRefresh(version, 'p2', until, T0)).toBe(false)
    const fresh = sealTokens(keys, {
      accessToken: 'a2',
      refreshToken: 'r2',
      expiresAt: T0.getTime(),
    })

    expect(await store.saveRefreshed(version, 'p2', fresh, T0)).toBe(false)
    expect(await store.saveRefreshed(version, 'p1', fresh, T0)).toBe(true)
    expect(await store.saveRefreshed(version, 'p1', fresh, T0)).toBe(false)
    const after = (await store.read())!

    expect(after.version).toBe(version + 1)
    expect(after.lockHolder).toBeUndefined()
    await store.markNeedsReconnect(after.version, 'refresh_refused', T0)
    expect((await store.read())?.status).toBe('needs_reconnect')
    expect(await store.claimRefresh(after.version, 'p3', until, T0)).toBe(false)
  })

  test('a connection start opens once', async () => {
    const store = mongoBotTokenStore()

    const verifier = sealTokens(keys, { accessToken: 'v', refreshToken: 'v', expiresAt: 0 }).access

    await store.addPending({
      _id: 'st',
      purpose: 'link',
      userId: OWNER,
      verifier,
      challenge: 'c',
      expiresAt: new Date(T0.getTime() + 60_000),
    })
    expect(await store.claimPending('st', 'bot', 'h0', T0)).toBeNull()
    expect(await store.claimPending('st', 'link', 'h1', T0)).toMatchObject({
      _id: 'st',
      bindingHash: 'h1',
    })
    expect(await store.claimPending('st', 'link', 'h2', T0)).toBeNull()
    expect((await store.takePending('st', T0))?.bindingHash).toBe('h1')
    expect(await store.takePending('st', T0)).toBeNull()
    expect((await store.read())?.username).toBe('mexericabot')
  })

  test('one row per post and person, one answer per mention, and counts for the limits', async () => {
    const store = mongoAckStore()

    expect(await store.insert(row(`${POST}:${OWNER}`))).toBe(true)
    expect(await store.insert(row(`${POST}:${OWNER}`))).toBe(false)
    expect(await store.insert(row(`${POST}:${STRANGER}`, STRANGER))).toBe(true)
    expect(await store.claimMention(`${POST}:${OWNER}`, 'm1')).toBe(true)
    expect(await store.claimMention(`${POST}:${STRANGER}`, 'm1')).toBe(false)
    await store.finish(`${POST}:${OWNER}`, 'answered', { replyId: '9' })
    expect(await ackRows().findOne({ _id: `${POST}:${OWNER}` })).toMatchObject({
      status: 'answered',
      replyId: '9',
    })
  })

  test('quota is reserved atomically under concurrency and given back', async () => {
    const store = mongoAckStore()
    const bucket = {
      id: `test-${new ObjectId().toHexString()}`,
      limit: 3,
      expiresAt: new Date(T0.getTime() + 60_000),
    }
    const other = { ...bucket, id: `${bucket.id}-b`, limit: 100 }
    const taken = await Promise.all(
      Array.from({ length: 12 }, () => store.reserve([other, bucket])),
    )

    expect(taken.filter(Boolean)).toHaveLength(3)
    await store.release([bucket.id, other.id])
    expect(await store.reserve([bucket])).toBe(true)
    expect(await store.reserve([bucket])).toBe(false)
  })

  test('one X account links to one person', async () => {
    const links = mongoXLinkStore()

    expect(await links.save({ _id: OWNER, xUserId: 'X-ANA', username: 'ana', linkedAt: T0 })).toBe(
      true,
    )
    expect(
      await links.save({ _id: STRANGER, xUserId: 'X-ANA', username: 'ana', linkedAt: T0 }),
    ).toBe(false)
    expect((await links.get(OWNER))?.xUserId).toBe('X-ANA')
    await links.remove(OWNER)
    expect(await links.get(OWNER)).toBeNull()
  })

  test('the save counts only once it is in the person’s conversation', async () => {
    const ack = row('saved-check')

    expect(await savedInConversation(ack)).toBe(false)
    await agentConversations().insertOne({
      sessionId: SESSION,
      userId: OWNER,
      teamId: TEAM,
      title: 'X',
      firstMessage: '',
      messageCount: 1,
      createdAt: T0,
      lastActiveAt: T0,
    } as never)
    expect(await savedInConversation(ack)).toBe(false)
    await agentMessages().insertOne({
      sessionId: SESSION,
      userId: OWNER,
      messageId: 'u1',
      index: 0,
      role: 'user',
      parts: [{ type: 'text', text: `URL: https://x.com/ana/status/${POST}` }],
      createdAt: T0,
      updatedAt: T0,
    } as never)
    expect(await savedInConversation(ack)).toBe(true)
    expect(await savedInConversation({ ...ack, userId: STRANGER })).toBe(false)
    expect(await savedInConversation({ ...ack, postId: POST.slice(0, -1) })).toBe(false)
    expect(
      await savedInConversation({ ...ack, createdAt: new Date(T0.getTime() + 60 * 60_000) }),
    ).toBe(false)
  })
})

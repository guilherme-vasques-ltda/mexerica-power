// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { fetchDirectoryUsers } from '@/lib/agent/directory'
import { closeDb, connectDb, withTransaction } from '@/lib/db'

import { REMOVED_PERSON_NAME } from '../../removed-person'

import { anonymizeAccount } from './anonymize'
import { DAY, NOW, ago, col, ids, reset, seedTeam } from './fixtures'
import { eraseOriginData } from './run'
import { jobs } from './store'

import type { AgentMessage } from '@/lib/agent/db/shared'
import type { ObjectId } from 'mongodb'

// Conversations still wait for their eraser: the account cannot go, so it is anonymized.
const waiting = () => ['agent_conversations']
const erase = (now = NOW) => eraseOriginData(now, undefined, waiting)

async function seedPerson(email: string, name: string) {
  const { oid } = ids()

  await col('users').insertOne({
    _id: oid,
    email,
    name,
    username: `${name.toLowerCase()}-${oid.toHexString().slice(-6)}`,
    avatarURL: 'https://lh3.googleusercontent.com/a/photo',
    language: 'pt-BR',
    passwordHash: 'hash',
    googleID: `g-${oid.toHexString()}`,
    appleID: `a-${oid.toHexString()}`,
    oidcID: `o-${oid.toHexString()}`,
    phone: '+5500000000000',
    mfa: { totp: { secret: 'secret' } },
    countryCode: 'BR',
    createdAt: ago(100),
    updatedAt: ago(100),
  })

  return oid
}

async function request(user: ObjectId, email: string, requestedAt: Date) {
  await col('account_deletion_requests').insertOne({
    _id: user.toHexString() as never,
    email,
    requestedAt,
    dueAt: new Date(requestedAt.getTime() + 30 * DAY),
    status: 'requested',
    updatedAt: requestedAt,
  })
}

const sender = (user: ObjectId, name: string, id = user.toHexString()) => ({
  type: 'user',
  id,
  displayName: name,
  email: `${name}@x.test`,
  avatarURL: 'https://lh3.googleusercontent.com/a/photo',
})

const meta = (from: Record<string, unknown>, extra = {}) => ({
  version: 1,
  source: 'nuphos',
  sentAt: ago(40).toISOString(),
  sender: from,
  ...extra,
})

/** A shared chat where both people wrote, mentioned, quoted and reacted to each other. */
async function seedChat(sessionId: string, ana: ObjectId, bia: ObjectId) {
  const a = ana.toHexString()
  const b = bia.toHexString()
  const both = {
    mentions: [
      { id: a, displayName: 'Ana' },
      { id: b, displayName: 'Bia' },
    ],
  }
  const reactions = [
    { emoji: '+1', by: { type: 'user', id: a, name: 'Ana' }, at: ago(40) },
    { emoji: '+1', by: { type: 'user', id: b, name: 'Bia' }, at: ago(40) },
  ]
  const row = (messageId: string, metadata: Record<string, unknown>, extra = {}) => ({
    sessionId,
    userId: b,
    messageId,
    index: Number(messageId.slice(1)),
    metadata,
    ...extra,
  })

  await col('agent_messages').insertMany([
    row('m1', meta(sender(ana, 'Ana'), both), { reactions }),
    // The same account id written in capitals by an older client.
    row('m2', meta(sender(ana, 'Ana', a.toUpperCase()))),
    row('m3', meta(sender(bia, 'Bia'), both), { reactions }),
    row('m4', meta(sender(bia, 'Bia'), { replyTo: { id: 'm1', authorName: 'Ana', text: 'oi' } })),
    row('m5', meta(sender(ana, 'Ana'), { replyTo: { id: 'm3', authorName: 'Bia', text: 'ola' } })),
    row(
      'm6',
      meta({
        type: 'agent',
        id: `tok-${a}`,
        displayName: 'Bot',
        onBehalfOf: { id: a, displayName: 'Ana' },
      }),
    ),
    row('m7', {
      version: 1,
      source: 'agent.resource',
      sentAt: ago(40).toISOString(),
      sender: { type: 'system', id: 'channel:c1', displayName: 'geral' },
      channelPost: { id: 'm1', text: 'oi', more: 0, sender: sender(ana, 'Ana') },
    }),
  ])
}

const message = async (sessionId: string, messageId: string) =>
  (await col('agent_messages').findOne(
    { sessionId, messageId },
    { projection: { _id: 0 } },
  )) as AgentMessage | null

describe.skipIf(!process.env.TEST_MONGODB_URI)('anonymizing a due account (MEP-1272)', () => {
  beforeAll(async () => {
    await connectDb()
    await reset()
  })
  afterAll(async () => {
    await closeDb()
  })

  test('the row loses address, name, photo, phone and sign-ins; the id and references stay', async () => {
    const tag = ids().hex
    const ana = await seedPerson(`ana.${tag}@x.test`, 'Ana')
    // Another person whose address differs only in letter case, in the same team.
    const bia = await seedPerson(`ANA.${tag}@x.test`, 'Bia')
    const team = await seedTeam(bia, undefined, [ana])
    const sessionId = `s-${tag}`
    const biaBefore = await col('users').findOne({ _id: bia })

    await seedChat(sessionId, ana, bia)
    const biaMessage = await message(sessionId, 'm3')

    await request(ana, `ana.${tag}@x.test`, ago(31))
    await erase()

    const row = await col('users').findOne({ _id: ana })

    expect(row).not.toBeNull()
    expect(row?.deletedAt).toBeInstanceOf(Date)
    expect(row?.mexericaAnonymizedAt).toEqual(NOW)
    expect(row?.name).toBe(REMOVED_PERSON_NAME)
    expect(row?.avatarURL).toBe('')
    expect(row?.email).toMatch(/^removed-[0-9a-f]{24}@removed\.invalid$/)
    expect(row?.username).toMatch(/^removed-[0-9a-f]{24}$/)
    for (const field of [
      'passwordHash',
      'googleID',
      'appleID',
      'oidcID',
      'phone',
      'mfa',
      'countryCode',
    ])
      expect([field, row?.[field]]).toEqual([field, undefined])
    // Nothing on the row still holds the old address or name, in any case.
    expect(JSON.stringify(row).toLowerCase()).not.toContain(`ana.${tag}`)
    expect(JSON.stringify(row)).not.toContain('"Ana"')

    const job = await jobs().findOne({ identity: ana.toHexString() })

    expect(job?.state).toBe('parents')
    expect(job?.hold?.reason).toBe('pending_domains')
    expect(job?.anonymized?.at).toEqual(NOW)
    expect(job?.anonymized?.fields).toEqual(
      expect.arrayContaining(['email', 'name', 'avatarURL', 'phone', 'googleID']),
    )
    expect(job?.anonymized?.copies).toEqual({
      senders: 3,
      onBehalfOf: 1,
      channelPosts: 1,
      mentions: 2,
      reactions: 2,
      replies: 1,
    })
    const req = await col('account_deletion_requests').findOne({
      _id: ana.toHexString() as never,
    })

    expect([req?.status, req?.email, req?.anonymizedAt]).toEqual(['requested', '', NOW])

    // The other person is untouched, and their team goes on without the person.
    expect(await col('users').findOne({ _id: bia })).toEqual(biaBefore)
    const members = (await col('teams').findOne({ _id: team }))?.members as { userId: ObjectId }[]

    expect(members.map((m) => m.userId)).toEqual([bia])

    // The person's messages stay with the team, now under the neutral label.
    for (const id of ['m1', 'm2', 'm5'])
      expect((await message(sessionId, id))?.metadata?.sender).toEqual({
        type: 'user',
        id: id === 'm2' ? ana.toHexString().toUpperCase() : ana.toHexString(),
        displayName: REMOVED_PERSON_NAME,
        removed: true,
      })
    const m1 = await message(sessionId, 'm1')

    expect(m1?.metadata?.mentions?.map((m) => m.displayName)).toEqual([REMOVED_PERSON_NAME, 'Bia'])
    expect(m1?.reactions?.map((r) => r.by.name)).toEqual([REMOVED_PERSON_NAME, 'Bia'])
    expect((await message(sessionId, 'm4'))?.metadata?.replyTo).toEqual({
      id: 'm1',
      authorName: REMOVED_PERSON_NAME,
      text: 'oi',
      removed: true,
    })
    expect((await message(sessionId, 'm5'))?.metadata?.replyTo?.authorName).toBe('Bia')
    expect((await message(sessionId, 'm6'))?.metadata?.sender.onBehalfOf).toEqual({
      id: ana.toHexString(),
      displayName: REMOVED_PERSON_NAME,
      removed: true,
    })
    expect((await message(sessionId, 'm7'))?.metadata?.channelPost?.sender).toEqual({
      type: 'user',
      id: ana.toHexString(),
      displayName: REMOVED_PERSON_NAME,
      removed: true,
    })
    // Bia's own message keeps her name, address and photo; only her mention of Ana changed.
    const m3 = await message(sessionId, 'm3')

    expect(m3?.metadata?.sender).toEqual(biaMessage?.metadata?.sender)
    expect(m3?.metadata?.mentions?.[1]).toEqual({ id: bia.toHexString(), displayName: 'Bia' })
    expect(m3?.reactions?.[1]?.by.name).toBe('Bia')

    // Readers that resolve a removed id show the label, never the random username.
    const directory = await fetchDirectoryUsers([ana.toHexString(), bia.toHexString()])

    expect(directory[ana.toHexString()]).toEqual({
      name: REMOVED_PERSON_NAME,
      username: '',
      avatarURL: '',
      removed: true,
    })
    expect(directory[bia.toHexString()]?.name).toBe('Bia')
    expect(directory[bia.toHexString()]?.removed).toBeUndefined()

    // A later pass, after the hold, changes nothing more: the random address does not rotate.
    await erase(new Date(NOW.getTime() + 8 * DAY))
    expect(await col('users').findOne({ _id: ana })).toEqual(row)
    expect((await jobs().findOne({ _id: job!._id }))?.anonymized).toEqual(job!.anonymized)
  })

  test('nothing is anonymized before the request is due', async () => {
    const tag = ids().hex
    const user = await seedPerson(`early.${tag}@x.test`, 'Cris')
    const before = await col('users').findOne({ _id: user })

    await request(user, `early.${tag}@x.test`, ago(29))
    await erase()
    expect(await col('users').findOne({ _id: user })).toEqual(before)
  })

  test('an account that is not disabled is never anonymized', async () => {
    const tag = ids().hex
    const user = await seedPerson(`live.${tag}@x.test`, 'Duda')
    const before = await col('users').findOne({ _id: user })

    await withTransaction(async (session) => {
      const fields = await anonymizeAccount(
        { kind: 'account', id: user.toHexString(), oid: user, jobId: 'j', now: NOW },
        ago(31),
        session,
      )

      expect(fields).toEqual([])
    })
    expect(await col('users').findOne({ _id: user })).toEqual(before)
  })
})

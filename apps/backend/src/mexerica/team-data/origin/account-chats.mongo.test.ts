// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { REMOVED_MESSAGE_TEXT, accountChats } from './account-chats'
import { DAY, NOW, ago, col, count, reset, seedTeam, seedUser } from './fixtures'
import { ORIGIN_DOMAINS, countAccountChats, eraseOriginData, originDomains } from './run'
import { jobs } from './store'

import type { Domain } from './types'
import type { ObjectId } from 'mongodb'

const none = () => []
const later = (days: number) => new Date(NOW.getTime() + days * DAY)
const withChats = (sharedText: 'remove' | 'keep' = 'remove', chats = accountChats(sharedText)) => [
  ...ORIGIN_DOMAINS,
  chats,
]
const erase = (domains: Domain[] = withChats(), now = NOW) => eraseOriginData(now, domains, none)

async function request(user: ObjectId) {
  await col('account_deletion_requests').insertOne({
    _id: user.toHexString() as never,
    email: 'x',
    requestedAt: ago(31),
    dueAt: ago(1),
    status: 'requested',
    updatedAt: ago(31),
  })
}

const secret = (who: string, what: string) => `${who} secret ${what}`
const from = (user: ObjectId, extra = {}) => ({
  version: 1,
  source: 'nuphos',
  sentAt: ago(40).toISOString(),
  sender: { type: 'user', id: user.toHexString(), displayName: 'Someone' },
  ...extra,
})

let serial = 0

async function chat(owner: ObjectId, fields: Record<string, unknown>) {
  const sessionId = `chat-${String(++serial)}-${owner.toHexString()}`

  await col('agent_conversations').insertOne({
    sessionId,
    userId: owner.toHexString(),
    title: 'A chat',
    firstMessage: '',
    ...fields,
  })

  return sessionId
}

async function say(
  sessionId: string,
  owner: ObjectId,
  messageId: string,
  text: string,
  metadata: Record<string, unknown> | undefined,
  extra: Record<string, unknown> = {},
  name = 'agent_messages',
) {
  await col(name).insertOne({
    sessionId,
    userId: owner.toHexString(),
    messageId,
    index: Number(messageId.replace(/\D/g, '')),
    role: 'user',
    parts: [{ type: 'text', text }],
    ...(metadata ? { metadata } : {}),
    ...extra,
  })
}

/** What hangs from a conversation, so an eraser that misses one shows. */
async function hang(sessionId: string, owner: ObjectId) {
  const userId = owner.toHexString()

  await col('agent_events').insertOne({ conversationId: sessionId, userId })
  await col('agent_reminders').insertOne({ sessionId, userId, text: 'r' })
  await col('agent_todos').insertOne({ taskId: sessionId, userId })
  await col('agent_resource_links').insertOne({ sessionId })
  await col('agent_task_reports').insertOne({ sessionId, userId })
  await col('mexerica_message_search_index').insertOne({
    sessionId,
    messageId: 'm1',
    ownerUserId: userId,
    attachments: [],
  })
}

const HANGING: [string, string][] = [
  ['agent_messages', 'sessionId'],
  ['agent_events', 'conversationId'],
  ['agent_reminders', 'sessionId'],
  ['agent_todos', 'taskId'],
  ['agent_resource_links', 'sessionId'],
  ['agent_task_reports', 'sessionId'],
  ['agent_conversations', 'sessionId'],
]

async function alone(owner: ObjectId, who: string, team: ObjectId) {
  const teamId = team.toHexString()
  const ids = [
    await chat(owner, {}),
    await chat(owner, { teamId, avatar: 'feirinha', generalAccess: 'none' }),
    await chat(owner, { teamId, generalAccess: 'none', participantIds: [] }),
  ]

  for (const id of ids) {
    await say(id, owner, 'm1', secret(who, 'alone'), from(owner))
    await hang(id, owner)
  }

  return ids
}

/** Everything the database still says, so no copy of a text hides. */
async function dump(names: string[]) {
  const all = await Promise.all(names.map((name) => col(name).find().toArray()))

  return JSON.stringify(all)
}
const KEPT = [
  'agent_messages',
  'agent_conversations',
  'mexerica_rewound_messages',
  'mexerica_message_search_index',
  'mexerica_attachment_texts',
]

async function world() {
  const ana = await seedUser(`ana${String(++serial)}@x.test`)
  const bia = await seedUser(`bia${String(serial)}@x.test`)
  const team = await seedTeam(bia, undefined, [ana])
  const teamId = team.toHexString()
  const mine = await alone(ana, 'ana', team)
  const theirs = await alone(bia, 'bia', team)
  const group = await chat(bia, {
    teamId,
    kind: 'channel',
    generalAccess: 'none',
    participantIds: [ana.toHexString()],
    agentSessionIds: [mine[1], theirs[1]],
    guestAgentIds: [mine[1]],
    firstMessage: secret('ana', 'group'),
    title: secret('ana', 'group'),
  })

  await say(group, bia, 'm1', secret('ana', 'group'), from(ana))
  await say(
    group,
    bia,
    'm2',
    'bia answers',
    from(bia, {
      replyTo: { id: 'm1', authorName: 'Ana', text: secret('ana', 'group') },
    }),
  )
  await say(
    group,
    bia,
    'm3',
    secret('ana', 'reply'),
    from(ana, {
      replyTo: { id: 'm2', authorName: 'Bia', text: 'bia answers' },
    }),
  )
  await say(group, bia, 'm9', secret('ana', 'rewound'), from(ana), {}, 'mexerica_rewound_messages')
  for (const messageId of ['m1', 'm2'])
    await col('mexerica_message_search_index').insertOne({
      sessionId: group,
      messageId,
      teamId,
      ownerUserId: bia.toHexString(),
      body: messageId === 'm1' ? secret('ana', 'group') : 'bia answers',
      attachments: [{ groupId: `g-${messageId}-${group}` }],
    })
  await col('mexerica_attachment_texts').insertOne({
    sessionId: group,
    groupId: `g-m1-${group}`,
    ownerUserId: bia.toHexString(),
    extractedText: secret('ana', 'file'),
  })
  const notice = (messageId: string, more: number, sender: ObjectId, text: string) =>
    say(theirs[1]!, bia, messageId, text, {
      version: 1,
      source: 'agent.resource',
      sentAt: ago(40).toISOString(),
      sender: { type: 'system', id: `channel:${group}`, displayName: 'geral' },
      channelPost: { id: 'm1', text, more, sender: from(sender).sender },
    })

  await notice('m5', 0, ana, secret('ana', 'notice'))
  await notice('m6', 0, bia, 'bia notice')
  // Ana's own open Task: the team may read it, so it stays, and an old message has no sender.
  const open = await chat(ana, {
    teamId,
    title: 'Prices',
    firstMessage: secret('ana', 'open'),
  })

  await say(open, ana, 'm1', secret('ana', 'open'), undefined)
  await say(open, ana, 'm2', 'the agent answers', undefined, {
    role: 'assistant',
  })
  for (const user of [ana, bia])
    await col('agent_devices').insertOne({
      userId: user.toHexString(),
      deviceId: `d-${user.toHexString()}`,
      label: 'x',
      lastSeen: { ip: '203.0.113.7', country: 'BR' },
    })
  await request(ana)

  return { ana, bia, mine, theirs, group, open }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the conversations of a deleted account', () => {
  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    await reset()
    for (const name of [...KEPT, 'agent_devices', ...HANGING.map(([each]) => each)])
      await col(name).deleteMany({})
  })
  afterAll(async () => {
    await closeDb()
  })

  const expectGone = async (w: Awaited<ReturnType<typeof world>>) => {
    for (const [name, field] of HANGING) {
      expect([name, await count(name, { [field]: { $in: w.mine } })]).toEqual([name, 0])
      expect([name, (await count(name, { [field]: { $in: w.theirs } })) >= 3]).toEqual([name, true])
    }
    expect(await dump(KEPT)).not.toContain('ana secret')
  }

  test('is off unless a server asks for it', async () => {
    const w = await world()

    expect(originDomains({ mode: 'off', sharedText: 'remove' })).toBe(ORIGIN_DOMAINS)
    expect(originDomains({ mode: 'count', sharedText: 'remove' })).toBe(ORIGIN_DOMAINS)
    expect(originDomains()).toBe(ORIGIN_DOMAINS)
    await erase(originDomains())
    expect(await count('agent_conversations', { sessionId: { $in: w.mine } })).toBe(3)
    expect(await dump(['agent_messages'])).toContain('ana secret group')
  })

  test('count says how much it would take, and writes nothing', async () => {
    await world()
    const before = await dump([...KEPT, 'agent_devices'])
    const [report] = await countAccountChats(NOW, {
      mode: 'count',
      sharedText: 'remove',
    })

    expect(report?.counts).toMatchObject({
      agent_conversations: 3,
      agent_messages: 3,
      agent_reminders: 3,
      shared_texts: 4,
      shared_notices: 1,
      'agent_devices.lastSeen': 1,
    })
    expect(await dump([...KEPT, 'agent_devices'])).toBe(before)
    expect(await jobs().countDocuments({})).toBe(0)
  })

  test('takes what only the person could open, and only the text where others go on', async () => {
    const w = await world()

    await erase()
    expect((await jobs().findOne({ identity: w.ana.toHexString() }))?.state).toBe('done')
    await expectGone(w)
    const group = await col('agent_messages')
      .find({ sessionId: w.group })
      .sort({ index: 1 })
      .toArray()

    expect(group.map((row) => (row.parts as { text: string }[])[0]!.text)).toEqual([
      REMOVED_MESSAGE_TEXT,
      'bia answers',
      REMOVED_MESSAGE_TEXT,
    ])
    expect(group[1]!.metadata).toMatchObject({
      replyTo: { id: 'm1', text: REMOVED_MESSAGE_TEXT },
    })
    expect(group[2]!.metadata).toMatchObject({
      replyTo: { id: 'm2', text: 'bia answers' },
    })
    const room = await col('agent_conversations').findOne({
      sessionId: w.group,
    })

    expect(room).toMatchObject({
      firstMessage: '',
      title: REMOVED_MESSAGE_TEXT,
      agentSessionIds: [w.theirs[1]],
      guestAgentIds: [],
    })
    expect(await count('mexerica_message_search_index', { sessionId: w.group })).toBe(1)
    const texts = await dump(['agent_messages'])

    for (const kept of ['bia notice', 'the agent answers']) expect(texts).toContain(kept)
    expect(await count('agent_messages', { 'parts.text': 'bia secret alone' })).toBe(3)
    expect(await count('agent_devices', { lastSeen: { $exists: true } })).toBe(1)
    expect(
      await count('agent_devices', {
        userId: w.bia.toHexString(),
        'lastSeen.country': 'BR',
      }),
    ).toBe(1)
  })

  test('a stop halfway changes nothing twice and is finished by the next run', async () => {
    const w = await world()
    const real = accountChats('remove')
    const stopping: Domain = {
      ...real,
      erase: async (...args) => {
        await real.erase(...args)
        throw new Error('test interruption')
      },
    }

    await erase(withChats('remove', stopping))
    // The transaction undid the deletion; the texts had already gone.
    expect(await count('agent_conversations', { sessionId: { $in: w.mine } })).toBe(3)
    await erase(withChats(), later(1))
    await expectGone(w)
    const after = await dump(KEPT)

    const target = {
      kind: 'account' as const,
      id: w.ana.toHexString(),
      oid: w.ana,
      jobId: 'again',
      now: later(3),
    }
    const manifest = await real.discover(target)

    expect(Object.values(manifest.counts).reduce((a, b) => a + b, 0)).toBe(0)
    expect(await real.effects!(target, manifest)[0]!.run()).toBe(true)
    expect(await dump(KEPT)).toBe(after)
  })

  test('keep leaves the words in the conversations other people go on using', async () => {
    const w = await world()

    await erase(withChats('keep'))
    expect(await count('agent_conversations', { sessionId: { $in: w.mine } })).toBe(0)
    expect(await count('agent_messages', { 'parts.text': 'ana secret group' })).toBe(1)
    expect(await count('agent_messages', { 'parts.text': 'ana secret open' })).toBe(1)
  })

  test('a team the person owned alone waits for its own erasure and goes with its conversations', async () => {
    const ana = await seedUser(`ana${String(++serial)}@x.test`)
    const own = await seedTeam(ana)
    const sessionId = await chat(ana, { teamId: own.toHexString() })

    await say(sessionId, ana, 'm1', secret('ana', 'team'), from(ana))
    await request(ana)
    await erase()
    expect((await jobs().findOne({ identity: ana.toHexString() }))?.hold?.reason).toBe(
      'waiting_children',
    )
    await erase(withChats(), later(31))
    expect(await count('agent_conversations', { sessionId })).toBe(0)
    expect(await dump(['agent_messages'])).not.toContain('ana secret')
  })

  test('two conversations under one id keep what hangs from it', async () => {
    const w = await world()

    await col('agent_conversations').insertOne({
      sessionId: w.mine[0],
      userId: w.bia.toHexString(),
      title: 'Same id',
    })
    await erase()
    expect(await count('agent_reminders', { sessionId: w.mine[0] })).toBe(1)
    expect(await count('agent_conversations', { sessionId: w.mine[1] })).toBe(0)
  })
})

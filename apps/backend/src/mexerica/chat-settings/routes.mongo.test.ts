import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'

import { releaseSettingsCard, releaseSettingsCardById } from './release'
import { mongoProposalStore as store } from './store'

import type { NuphosTeam } from '@/lib/identity'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const alice = new ObjectId().toHexString()
const bob = new ObjectId().toHexString()
const sessionId = `chat-settings-${new ObjectId().toHexString()}`
const savedFlag = config.byos.mexericaChatSettings
let app: typeof import('@/index-app').app
let tools: typeof import('./tools')

if (mongoEnabled) {
  const { useIdentity } = await import('@/lib/test/doubles/identity')

  useIdentity({
    authenticateToken: (token: string) =>
      Promise.resolve(
        [alice, bob].includes(token)
          ? {
              user: { id: token, email: 'fixture@example.com', name: 'Fixture' },
              sessionId: `s-${token}`,
            }
          : null,
      ),
    getTeamMembership: (userId, teamId) =>
      Promise.resolve(teamId === team && [alice, bob].includes(userId) ? { role: 'EDITOR' } : null),
    getMyTeams: (userId) =>
      Promise.resolve(
        [alice, bob].includes(userId) ? [{ id: team, role: 'EDITOR' } as NuphosTeam] : [],
      ),
  })
  app = (await import('@/index-app')).app
  tools = await import('./tools')
}

const approve = (id: string, user: string, requestId: string) =>
  app.request(`/mexerica-settings/proposals/${id}/approve`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${user}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, requestId }),
  })

async function propose(title: string, requestId: string): Promise<string> {
  const module = tools.chatSettingsToolModule(undefined, { mexericaChatSettings: true })
  const handlers = module.handlers({ userId: alice, teamId: team, sessionId, locale: 'pt-BR' })
  const result = (await handlers.mexerica_settings_propose!({
    setting: 'bot.name',
    value: title,
  })) as {
    content: { text: string }[]
  }
  const { proposalId } = JSON.parse(result.content[0]!.text) as { proposalId: string }

  await agentConversations().updateOne({ sessionId, userId: alice }, {
    $push: {
      inputRequests: {
        id: requestId,
        category: 'preference',
        question: 'Renomear?',
        options: ['Autorizar', 'Manter'],
        mexericaSettings: { proposalId },
        status: 'open',
        askedAt: new Date(),
      },
    },
  } as never)

  return proposalId
}

const title = async () => (await agentConversations().findOne({ sessionId }))?.title

describe.skipIf(!mongoEnabled)('settings changed from the chat, through the real routes', () => {
  beforeAll(async () => {
    await connectDb()
    config.byos.mexericaChatSettings = true
    await agentConversations().insertOne({
      sessionId,
      userId: alice,
      teamId: team,
      title: 'Old name',
      inputRequests: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
  })

  afterAll(async () => {
    config.byos.mexericaChatSettings = savedFlag
    await agentConversations().deleteMany({ sessionId })
    await db().collection('mexerica_chat_setting_proposals').deleteMany({ sessionId })
    await closeDb()
  })

  test('the owner authorizes and the screen route renames the Bot; nobody else can', async () => {
    const id = await propose('New name', 'card-1')

    expect(await store.get(id)).toMatchObject({
      status: 'open',
      before: 'Old name',
      after: 'New name',
    })
    expect((await approve(id, bob, 'card-1')).status).toBe(404)
    expect(await title()).toBe('Old name')

    const res = await approve(id, alice, 'card-1')

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ status: 'done', answered: true })
    expect(await title()).toBe('New name')
    expect(
      (await agentConversations().findOne({ sessionId }))?.inputRequests?.map((card) => card.id),
    ).toEqual([])
    expect(await store.get(id)).toMatchObject({
      status: 'done',
      decidedBy: alice,
      requestId: 'card-1',
      result: { status: 200 },
    })
    expect((await approve(id, alice, 'card-1')).status).toBe(409)
  })

  test('a name changed in the app after the proposal is not overwritten', async () => {
    const id = await propose('Third name', 'card-2')

    await agentConversations().updateOne({ sessionId }, { $set: { title: 'Renamed in the app' } })
    const res = await approve(id, alice, 'card-2')

    expect(res.status).toBe(409)
    expect(await title()).toBe('Renamed in the app')
    expect(await store.get(id)).toMatchObject({
      status: 'failed',
      result: { code: 'changed_since_proposed' },
    })
  })

  test('two approvals racing on Mongo run the change once', async () => {
    const id = await propose('Raced name', 'card-3')
    const results = await Promise.all([approve(id, alice, 'card-3'), approve(id, alice, 'card-3')])

    expect(results.map((res) => res.status).sort((a, b) => a - b)).toEqual([200, 409])
    expect(await title()).toBe('Raced name')
  })

  test('the index that lets one change per setting run at a time is there', async () => {
    const indexes = await db().collection('mexerica_chat_setting_proposals').indexes()

    expect(indexes).toHaveLength(3)
    expect(indexes.find((index) => index.key.running)).toMatchObject({ unique: true })
  })

  test('two proposals for the same name racing: only one is written', async () => {
    const first = await propose('Name A', 'card-4')
    const second = await propose('Name B', 'card-5')
    const results = await Promise.all([
      approve(first, alice, 'card-4'),
      approve(second, alice, 'card-5'),
    ])
    const statuses = results.map((res) => res.status).sort((a, b) => a - b)
    const done = await db()
      .collection('mexerica_chat_setting_proposals')
      .countDocuments({
        sessionId,
        status: 'done',
        _id: { $in: [new ObjectId(first), new ObjectId(second)] },
      })

    expect(statuses).toEqual([200, 409])
    expect(done).toBe(1)
    expect(['Name A', 'Name B']).toContain((await title()) ?? '')
  })

  test('an answer that closes the card first takes the proposal down; one while it runs is refused', async () => {
    const first = await propose('Name C', 'card-6')

    expect(await releaseSettingsCard({ mexericaSettings: { proposalId: first } })).toBe(true)
    expect((await approve(first, alice, 'card-6')).status).toBe(409)
    expect(await title()).not.toBe('Name C')

    const second = await propose('Name D', 'card-7')

    await store.claim(second, { userId: alice, requestId: 'card-7' }, 'executing', new Date())
    expect(await releaseSettingsCard({ mexericaSettings: { proposalId: second } })).toBe(false)
    expect(await releaseSettingsCardById(sessionId, alice, 'card-7')).toBe(false)
    await store.finish(second, 'failed', { status: 0 }, new Date())
  })

  test('an expiry is taken once, never over a running change, and an untold one reopens', async () => {
    const id = await propose('Name F', 'card-9')
    const late = new Date(Date.now() + 24 * 60 * 60 * 1000)

    expect(await store.expire(id, new Date())).toBe(false)
    expect(await store.expire(id, late)).toBe(true)
    expect(await store.expire(id, late)).toBe(false)
    await store.reopen(id)
    expect(await store.get(id)).toMatchObject({ status: 'open' })
    expect((await store.get(id))?.result).toBeUndefined()

    const running = await propose('Name G', 'card-10')

    await store.claim(running, { userId: alice, requestId: 'card-10' }, 'executing', new Date())
    expect(await store.expire(running, late)).toBe(false)
    await store.reopen(running)
    expect(await store.get(running)).toMatchObject({ status: 'open' })
    expect((await store.get(running))?.decidedBy).toBeUndefined()
    await store.finish(running, 'failed', { status: 0 }, new Date())
  })

  test('another conversation of the same person cannot withdraw the card', async () => {
    const id = await propose('Name E', 'card-8')

    expect(await releaseSettingsCardById('some-other-conversation', alice, 'card-8')).toBe(true)
    expect((await store.get(id))?.status).toBe('open')
    expect((await approve(id, alice, 'card-8')).status).toBe(200)
    expect(await title()).toBe('Name E')
  })
})

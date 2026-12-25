import '@/routes/agent'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { updateBotSelf } from '@/lib/agent/db/maintenance'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { INSTRUCTION_VERSIONS_TEAM_DATA } from '@/mexerica/team-data/instruction-versions-data'
import { agent } from '@/routes/agent/router'

import { APPROVED_CARD } from './source'
import { instructionVersions, MAX_INSTRUCTION_VERSIONS } from './store'

const TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const MATE = new ObjectId().toHexString()
const PERSON = { sessionId: 'app-session' }

let caller: { id: string; auth: Record<string, unknown> }
let bot = ''

useIdentity({
  authenticateToken: async () => ({ user: { id: caller.id }, ...caller.auth }) as never,
  getTeamMembership: async (_user, id) => (id === TEAM ? { role: 'MEMBER' } : null) as never,
})

const app = new Hono().route('/agent', agent)

app.onError(errorHandler)

async function call(method: string, path = '', body?: object, env?: object) {
  const response = await app.request(
    `/agent/conversations/${bot}/instructions${path}?teamId=${TEAM}`,
    {
      method,
      headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
    env,
  )

  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

const save = (instructions: string, env?: object) => call('PATCH', '', { instructions }, env)
const restore = (revision: number, expectedRevision: number) =>
  call('POST', `/versions/${revision}/restore`, { expectedRevision })
const text = async () => (await agentConversations().findOne({ sessionId: bot }))?.instructions
const kept = async () =>
  (await instructionVersions().find({ sessionId: bot }).sort({ revision: 1 }).toArray()).map(
    (row) => [row.revision, row.source, row.instructions],
  )

describe.skipIf(!process.env.TEST_MONGODB_URI)('instruction versions, on a real database', () => {
  beforeAll(connectDb)

  beforeEach(async () => {
    caller = { id: OWNER, auth: PERSON }
    bot = `versions-${new ObjectId().toHexString()}`
    await agentConversations().insertOne({
      sessionId: bot,
      teamId: TEAM,
      userId: OWNER,
      title: 'Ada',
      avatar: 'base',
      messageCount: 0,
      createdAt: new Date(),
      instructions: 'First.',
    } as never)
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: TEAM })
    await instructionVersions().deleteMany({ teamId: TEAM })
    await closeDb()
  })

  test('the first change also keeps the text the Bot already had', async () => {
    expect((await save('Second.')).status).toBe(200)
    expect(await kept()).toEqual([
      [1, 'earlier', 'First.'],
      [2, 'person', 'Second.'],
    ])
    const list = await call('GET', '/versions')

    expect(list.body).toEqual({
      items: [
        { revision: 2, source: 'person', createdAt: expect.any(String) },
        { revision: 1, source: 'earlier' },
      ],
    })
    expect((await call('GET', '/versions/1')).body).toEqual({
      item: { revision: 1, source: 'earlier', instructions: 'First.' },
    })
  })

  test('each way of changing them is told apart by the server', async () => {
    await save('By the owner.')
    await save('By card.', APPROVED_CARD)
    await save('Pretending.', { ...APPROVED_CARD })
    caller = { id: OWNER, auth: { ...PERSON, agentRun: true } }
    expect((await save('By the Bot.')).status).toBe(403)
    await updateBotSelf(bot, OWNER, TEAM, { instructions: 'By update_self.' })
    await updateBotSelf(bot, OWNER, TEAM, { instructions: 'Imported.' }, 'bot_import')

    expect((await kept()).slice(1).map(([, source, at]) => [source, at])).toEqual([
      ['person', 'By the owner.'],
      ['card', 'By card.'],
      ['person', 'Pretending.'],
      ['bot', 'By update_self.'],
      ['import', 'Imported.'],
    ])
  })

  test('a key the text already had does not outlive its removal', async () => {
    const key = `ghp_${'a1B2c3D4e5F6'.repeat(3)}`

    await agentConversations().updateOne(
      { sessionId: bot },
      { $set: { instructions: `Use ${key}.` } },
    )
    expect((await save('Use the vault.')).status).toBe(200)
    expect(await kept()).toEqual([[1, 'person', 'Use the vault.']])
    expect(JSON.stringify(await instructionVersions().find({}).toArray())).not.toContain(key)
  })

  test('the same text, or another field, keeps no version', async () => {
    await save('First.')
    await updateBotSelf(bot, OWNER, TEAM, { title: 'Bia' })
    expect(await kept()).toEqual([])
  })

  test('a Bot without instructions starts its history with the first ones', async () => {
    await agentConversations().updateOne({ sessionId: bot }, { $unset: { instructions: '' } })
    await save('Hello.')
    expect(await kept()).toEqual([[1, 'person', 'Hello.']])
  })

  test('a text another server wrote without history is kept before it is replaced', async () => {
    await save('Second.')
    await agentConversations().updateOne({ sessionId: bot }, { $set: { instructions: 'Loose.' } })
    await save('Third.')
    expect((await kept()).map(([, , at]) => at)).toEqual(['First.', 'Second.', 'Loose.', 'Third.'])
  })

  test('past the limit the oldest go and the newest stays', async () => {
    for (let n = 1; n <= MAX_INSTRUCTION_VERSIONS + 3; n += 1) await save(`Text ${n}`)
    const rows = await kept()

    expect(rows).toHaveLength(MAX_INSTRUCTION_VERSIONS)
    expect(rows.at(-1)?.[2]).toBe(`Text ${MAX_INSTRUCTION_VERSIONS + 3}`)
    expect(await text()).toBe(`Text ${MAX_INSTRUCTION_VERSIONS + 3}`)
  })

  test('restoring saves a new version, keeps the rest, and asked twice changes nothing', async () => {
    await save('Second.')
    expect(await restore(1, 2)).toEqual({
      status: 200,
      body: { instructions: 'First.', revision: 3 },
    })
    expect(await restore(1, 2)).toEqual({
      status: 200,
      body: { instructions: 'First.', revision: 3 },
    })
    expect(await text()).toBe('First.')
    expect((await kept()).map(([revision, source]) => [revision, source])).toEqual([
      [1, 'earlier'],
      [2, 'person'],
      [3, 'restore'],
    ])
    const saved = await agentConversations().findOne({ sessionId: bot })

    expect([saved?.title, saved?.avatar]).toEqual(['Ada', 'base'])
  })

  test('restoring from a list that is behind is refused and changes nothing', async () => {
    await save('Second.')
    await save('Third.')
    expect((await restore(1, 2)).status).toBe(409)
    expect(await text()).toBe('Third.')
    expect(await kept()).toHaveLength(3)
  })

  test('changes made at once are all kept, in the order they landed', async () => {
    const texts = ['A', 'B', 'C', 'D', 'E']

    await Promise.all(texts.map((at) => save(at)))
    const rows = await kept()

    expect(rows.map(([revision]) => revision)).toEqual([1, 2, 3, 4, 5, 6])
    expect(new Set(rows.slice(1).map(([, , at]) => at))).toEqual(new Set(texts))
    expect(await text()).toBe(rows.at(-1)?.[2] as string)
  })

  test('a version that cannot be kept leaves the instructions as they were', async () => {
    const refuse = (validator: object) =>
      db().command({ collMod: 'mexerica_bot_instruction_versions', validator })

    await save('Second.')
    await refuse({ instructions: { $ne: 'Refused.' } })
    try {
      expect((await save('Refused.')).status).toBe(500)
    } finally {
      await refuse({})
    }
    expect(await text()).toBe('Second.')
    expect(await kept()).toHaveLength(2)
  })

  test('an old version that holds a key is not restored', async () => {
    const key = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ')

    await save('Clean.')
    await instructionVersions().updateOne(
      { sessionId: bot, revision: 1 },
      { $set: { instructions: key } },
    )
    expect((await restore(1, 2)).status).toBe(422)
    expect(await text()).toBe('Clean.')
  })

  test('nobody but the owner, signed in to the app, lists, reads or restores', async () => {
    await save('Second.')
    for (const [who, status] of [
      [{ id: MATE, auth: PERSON }, 404],
      [{ id: OWNER, auth: {} }, 403],
      [{ id: OWNER, auth: { ...PERSON, agentRun: true } }, 403],
      [{ id: OWNER, auth: { ...PERSON, cliToken: { kind: 'user' } } }, 403],
    ] as const) {
      caller = who
      expect((await call('GET', '/versions')).status).toBe(status)
      expect((await call('GET', '/versions/1')).status).toBe(status)
      expect((await restore(1, 2)).status).toBe(status)
    }
    expect(await text()).toBe('Second.')
  })

  test('the team’s and the account’s deletion take the versions', async () => {
    await save('Second.')
    await INSTRUCTION_VERSIONS_TEAM_DATA.eraseAccount?.(OWNER)
    expect(await kept()).toEqual([])
    await save('Third.')
    await INSTRUCTION_VERSIONS_TEAM_DATA.eraseTeam?.(TEAM)
    expect(await kept()).toEqual([])
  })
})

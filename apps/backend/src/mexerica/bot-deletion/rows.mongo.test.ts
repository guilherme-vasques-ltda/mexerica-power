// What a deleted Bot leaves in each collection, against a real database (MEP-1606).
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { BY_BOT, BY_SESSION, eraseRows } from './rows'

const TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const bot = `bot-${TEAM}`
const chat = `chat-${TEAM}`
const other = `other-${TEAM}`
const deletion = { _id: bot, teamId: TEAM, userId: OWNER, sessionIds: [bot, chat] }
const run = { fixture: TEAM, teamId: TEAM, userId: OWNER }
const touched = new Set<string>()

const rows = (name: string) => {
  touched.add(name)

  return db().collection<Record<string, unknown>>(name)
}
/** `a.b` as `{ a: { b } }`. */
const named = (field: string, value: string): Record<string, unknown> => {
  const [first = '', ...rest] = field.split('.')

  return { [first]: rest.length ? named(rest.join('.'), value) : value }
}
/** What a collection asks to be unique, so each made up row can have its own. */
const uniqueFields = async (name: string) =>
  (
    await rows(name)
      .indexes()
      .catch(() => [])
  )
    .filter((index) => index.unique)
    .flatMap((index) => Object.keys(index.key as Record<string, unknown>))
const left = (name: string, field: string) => rows(name).distinct(field, { fixture: TEAM })

describe.skipIf(!process.env.TEST_MONGODB_URI)('the rows of a deleted Bot', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterEach(async () => {
    for (const name of touched) await rows(name).deleteMany({ fixture: TEAM })
  })

  afterAll(closeDb)

  test('every listed collection loses the rows of the Bot and keeps the others', async () => {
    const lists = [
      ...Object.entries(BY_SESSION).map(([name, field]) => ({ name, field, ids: [bot, chat] })),
      ...Object.entries(BY_BOT).map(([name, field]) => ({ name, field, ids: [bot] })),
    ]

    for (const { name, field, ids } of lists) {
      const unique = await uniqueFields(name)

      for (const id of [...ids, other])
        await rows(name).insertOne({
          ...Object.assign({}, ...unique.map((key) => named(key, id))),
          ...run,
          ...named(field, id),
        })
    }
    await eraseRows(deletion)
    const kept = await Promise.all(
      lists.map(async ({ name, field }) => [name, await left(name, field)]),
    )

    expect(kept).toEqual(lists.map(({ name }) => [name, [other]]))
  })

  test('a way of working the person accepted stays, and one only offered goes', async () => {
    for (const [state, sessionId] of [
      ['applied', bot],
      ['proposed', chat],
      ['dismissed', bot],
      ['proposed', other],
    ])
      await rows('mexerica_method_proposals').insertOne({
        ...run,
        _id: `${state}-${sessionId}` as never,
        sessionId,
        state,
      })
    await eraseRows(deletion)

    expect(await left('mexerica_method_proposals', '_id')).toEqual([
      `applied-${bot}`,
      `proposed-${other}`,
    ])
  })

  test('the memories kept for the Bot go, and the ones of the person stay', async () => {
    await rows('agent_memories').insertMany([
      { ...run, restrictedToSessionId: bot, content: 'goes' },
      { ...run, restrictedToSessionId: other, content: 'of another Bot' },
      { ...run, content: 'of the person' },
    ])
    await eraseRows(deletion)

    expect((await left('agent_memories', 'content')).toSorted()).toEqual([
      'of another Bot',
      'of the person',
    ])
  })

  test('the record of an import forgets the Bot and keeps what else came with it', async () => {
    const entry = (key: string) => ({ key, instructions: `about ${key}` })
    const group = { key: 'one', kind: 'chat', sessionId: 'a-group' }

    await rows('agent_bot_imports').insertOne({
      ...run,
      manifest: { bots: [entry('one'), entry('two')], chats: [entry('one')] },
      items: [
        { key: 'one', kind: 'bot', sessionId: bot, privateChatId: chat },
        { key: 'two', kind: 'bot', sessionId: other },
        { ...group, members: [bot, other], lead: bot },
      ],
      avatars: { one: 'picture', two: 'picture' },
    })
    await eraseRows(deletion)
    const [kept] = await rows('agent_bot_imports').find({ fixture: TEAM }).toArray()

    expect(kept?.manifest).toEqual({ bots: [entry('two')], chats: [entry('one')] })
    expect(kept?.items).toEqual([
      { key: 'two', kind: 'bot', sessionId: other },
      { ...group, members: [other] },
    ])
    expect(kept?.avatars).toEqual({ two: 'picture' })
  })

  test('a private room goes with its packets, and a linked bot forgets only that chat', async () => {
    for (const [id, roomId] of [
      [bot, `room-${bot}`],
      [other, `room-${other}`],
    ]) {
      await rows('mexerica_private_rooms').insertOne({ ...run, botSessionId: id, roomId })
      await rows('mexerica_private_packets').insertOne({ ...run, roomId, seq: 1 })
    }
    await rows('mexerica_external_bot_bridge').insertOne({
      ...run,
      _id: `link-${TEAM}` as never,
      grants: [{ channel: chat }, { channel: other }],
      turns: [
        { channel: chat, text: 'goes' },
        { channel: other, text: 'stays' },
      ],
    })
    await eraseRows(deletion)

    expect(await left('mexerica_private_rooms', 'roomId')).toEqual([`room-${other}`])
    expect(await left('mexerica_private_packets', 'roomId')).toEqual([`room-${other}`])
    expect(await rows('mexerica_external_bot_bridge').findOne({ fixture: TEAM })).toMatchObject({
      grants: [{ channel: other }],
      turns: [{ channel: other, text: 'stays' }],
    })
  })
})

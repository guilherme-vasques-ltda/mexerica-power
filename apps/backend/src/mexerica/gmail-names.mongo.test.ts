import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { connectionNames } from './connection-names'

import type { ConnectionNameSource } from './connection-names'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const scope = `personal:${new ObjectId().toHexString()}:gmail`

const row = (id: string, minute: number, initial?: ConnectionNameSource['initial']) => ({
  id,
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)),
  fallback: 'person@example.com',
  visible: true,
  editable: true,
  ...(initial ? { initial } : {}),
})

describe.skipIf(!mongoEnabled)('named Gmail accounts in the connection names API', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await db()
      .collection('mexerica_connection_names')
      .deleteOne({ _id: scope as never })
    await closeDb()
  })

  test('each account keeps the label it had: its number or its chosen name', async () => {
    const rows = [
      row('a', 1, { number: 2 }),
      row('b', 2, { name: 'Trabalho' }),
      row('c', 3, { number: 1 }),
    ]
    const names = await connectionNames(scope, 'Gmail', async () => rows)

    expect(names.map(({ id, displayName }) => [id, displayName])).toEqual([
      ['a', 'Gmail 2'],
      ['b', 'Trabalho'],
      ['c', 'Gmail 1'],
    ])

    // Once stored, the older name is no longer read: a rename wins.
    const b = names.find(({ id }) => id === 'b')!

    await connectionNames(scope, 'Gmail', async () => rows, {
      id: 'b',
      name: null,
      revision: b.revision,
    })
    const after = await connectionNames(scope, 'Gmail', async () => rows)

    expect(after.find(({ id }) => id === 'b')?.displayName).toBe('Gmail 3')
    expect(after.find(({ id }) => id === 'a')?.displayName).toBe('Gmail 2')
  })

  test('an account that only had an automatic number still takes the name chosen before', async () => {
    const thirdScope = `${scope}:y`
    const before = await connectionNames(thirdScope, 'Gmail', async () => [
      row('a', 1),
      row('b', 2),
    ])

    expect(before.map(({ name }) => name)).toEqual([null, null])
    const after = await connectionNames(thirdScope, 'Gmail', async () => [
      row('a', 1, { name: 'Pessoal' }),
      row('b', 2, { number: 2 }),
    ])

    await db()
      .collection('mexerica_connection_names')
      .deleteOne({ _id: thirdScope as never })
    expect(after.map(({ displayName }) => displayName)).toEqual(['Pessoal', 'Gmail 2'])
  })

  test('a number already taken or a reserved name is not brought over', async () => {
    const otherScope = `${scope}:x`
    const names = await connectionNames(otherScope, 'Gmail', async () => [
      row('a', 1, { number: 1 }),
      row('b', 2, { number: 1 }),
      row('c', 3, { name: 'Gmail 7' }),
    ])

    await db()
      .collection('mexerica_connection_names')
      .deleteOne({ _id: otherScope as never })
    expect(new Set(names.map(({ displayName }) => displayName)).size).toBe(3)
    expect(names.find(({ id }) => id === 'c')?.name).toBeNull()
  })
})

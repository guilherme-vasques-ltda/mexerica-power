import { expect, spyOn, test } from 'bun:test'

import { perTranscript } from './per-transcript'

const row = { sessionId: 'a', userId: 'owner', teamId: 'team', transcriptUpdatedAt: new Date(1) }

function counted() {
  const batches: string[][] = []
  const list = perTranscript(async (rows) => {
    batches.push(rows.map((chat) => chat.sessionId))

    return new Map(rows.map((chat) => [chat.sessionId, batches.length]))
  })

  return { list, batches }
}

test('only changed rows return to the database in a single batch', async () => {
  const { list, batches } = counted()
  const page = [row, { ...row, sessionId: 'b' }, { ...row, sessionId: 'c' }]

  await list(page)
  await list(page)
  const result = await list([
    row,
    { ...page[1]!, messageCount: 2 },
    { ...page[2]!, transcriptUpdatedAt: new Date(2) },
  ])

  expect(batches).toEqual([
    ['a', 'b', 'c'],
    ['b', 'c'],
  ])
  expect(result.get('a')).toBe(1)
  expect(result.get('b')).toBe(2)
})

test('a new team or owner cannot reuse another scope, and unstamped rows always read', async () => {
  const { list, batches } = counted()

  for (const change of [
    {},
    { userId: 'next' },
    { teamId: 'other' },
    { transcriptUpdatedAt: undefined },
    { transcriptUpdatedAt: undefined },
  ])
    await list([{ ...row, ...change }])
  expect(batches).toHaveLength(5)
})

test('reading does not extend the expiry of the same timestamp', async () => {
  const clock = spyOn(Date, 'now')
  const { list, batches } = counted()

  try {
    for (const time of [0, 29_999, 30_000]) {
      clock.mockReturnValue(time)
      await list([row])
    }
    expect(batches).toHaveLength(2)
  } finally {
    clock.mockRestore()
  }
})

test('a transcript still for a minute is reused by a list read every 30 s, and read again in time', async () => {
  const clock = spyOn(Date, 'now')
  const { list, batches } = counted()

  try {
    for (const time of [60_001, 90_001, 360_000, 360_001]) {
      clock.mockReturnValue(time)
      await list([row])
    }
    expect(batches).toHaveLength(2)
    await list([{ ...row, transcriptUpdatedAt: new Date(360_001) }])
    expect(batches).toHaveLength(3)
  } finally {
    clock.mockRestore()
  }
})

test('missing results and failed reads are retried', async () => {
  let calls = 0
  const list = perTranscript(async () => {
    calls++
    if (calls === 1) throw new Error('offline')

    return calls === 2 ? new Map<string, number>() : new Map([[row.sessionId, calls]])
  })

  await expect(list([row])).rejects.toThrow('offline')
  expect((await list([row])).size).toBe(0)
  expect((await list([row])).get('a')).toBe(3)
})

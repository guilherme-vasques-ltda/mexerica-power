import { beforeEach, expect, test } from 'bun:test'

import { useRedis } from '@/lib/test/doubles/redis'

import { keepShared, readShared } from './shared-memory'

import type { ToolResult } from '@/lib/mcp/protocol'

const values = new Map<string, string>()
const redis = {
  set: async (key: string, value: string) => {
    values.set(key, value)

    return 'OK'
  },
  get: async (key: string) => values.get(key) ?? null,
}

useRedis({
  redisEnabled: () => true,
  withRedis: (async (op: (client: never) => Promise<unknown>) => op(redis as never)) as never,
})

const { keep, keptAnywhere } = await import('./official-mcp/treg/pending')

beforeEach(() => values.clear())

test('what one server keeps, another reads', async () => {
  await keepShared('card:1', { operation: 'send' }, 1_000)
  expect(await readShared<{ operation: string }>('card:1')).toEqual({ operation: 'send' })
  expect(await readShared('card:2')).toBeNull()
})

test('a paid answer still coming on another server is waited for, by its own conversation only', async () => {
  const answer: ToolResult = { content: [{ type: 'text', text: 'late' }] }
  const { promise, resolve } = Promise.withResolvers<ToolResult>()
  const ref = keep('ana:chat', promise)

  await Bun.sleep(5)
  const elsewhere = { here: false, pollMs: 5 }

  expect(await keptAnywhere('ana:other', ref, elsewhere)).toBeNull()
  const waiting = await keptAnywhere('ana:chat', ref, elsewhere)

  expect(waiting).not.toBeNull()
  resolve(answer)
  expect(await waiting!.answer).toEqual(answer)
  expect(await keptAnywhere('ana:chat', crypto.randomUUID(), elsewhere)).toBeNull()
})

import { expect, test } from 'bun:test'

import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { useRedis } from '@/lib/test/doubles/redis'

import { newOutput } from './received-output'
import { heardOrSavedMeta, noteSaved, savedOutputMeta } from './saved-output'
import { savingOutput } from './saving-output'

import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const keys = new Map<string, string>()

useRedis({
  redisEnabled: () => true,
  withRedis: (op) =>
    op({
      get: (key: string) => Promise.resolve(keys.get(key) ?? null),
      // Moving on only is the script's: saved-output.integration.test.ts runs it on a real Redis.
      eval: (
        _script: string,
        _keys: number,
        key: string,
        _n: string,
        _run: string,
        value: string,
      ) => Promise.resolve(keys.set(key, value) && 1),
    } as never),
})

const hear = (n: number) =>
  newOutput({ sessionId: 'sess', _meta: { 'ai.mexerica/output': { run: 'a', n } } })

test('only what was heard before a save began counts as saved, and only once it is stored', async () => {
  sessionsByConversation.set('team:chat', { openabSessionId: 'sess' } as TeamSession)
  hear(3)
  await savingOutput('team', 'chat', async () => {
    hear(4)
    expect(await savedOutputMeta('sess')).toBeUndefined()
  })
  expect(await savedOutputMeta('sess')).toEqual({
    'ai.mexerica/outputReceived': { run: 'a', n: 3 },
  })
  await savingOutput('team', 'chat', () => Promise.reject(new Error('no database'))).catch(() => {})
  expect(await savedOutputMeta('sess')).toMatchObject({ 'ai.mexerica/outputReceived': { n: 3 } })
  sessionsByConversation.clear()
})

test('a server that holds a session again asks for nothing another one already stored', async () => {
  const from = (n: number, run = 'a') => ({ 'ai.mexerica/outputReceived': { run, n } })

  keys.clear()
  hear(10)
  expect(await heardOrSavedMeta('sess')).toEqual(from(10))
  await noteSaved('sess', { run: 'a', n: 40 })
  expect(await heardOrSavedMeta('sess')).toEqual(from(40))
  hear(41)
  expect(await heardOrSavedMeta('sess')).toEqual(from(41))
  await noteSaved('sess', { run: 'b', n: 2 })
  expect(await heardOrSavedMeta('sess')).toEqual(from(2, 'b'))
})

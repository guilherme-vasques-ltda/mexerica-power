import { afterAll, expect, test } from 'bun:test'

import { config } from '@/config'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'

import type * as dbActual from '@/lib/db'

useRedis({ redisEnabled: () => false, withRedis: async () => null })

const updates: Record<string, unknown>[][] = []

useDb({
  db: (() => ({
    collection: () => ({
      updateOne: async (...args: Record<string, unknown>[]) => {
        updates.push(args)

        return { matchedCount: 1 }
      },
      findOne: async () => null,
      find: () => ({ toArray: async () => [] }),
    }),
  })) as unknown as typeof dbActual.db,
})
useIdentity({ getTeamMembership: async () => ({ role: 'member' }) as never })

const saved = { ...config.byos }
const publicUrl = config.agent.publicBackendUrl

config.agent.publicBackendUrl = 'https://api.example.test'
afterAll(() => {
  Object.assign(config.byos, saved)
  config.agent.publicBackendUrl = publicUrl
})

const { decisionToolModule } = await import('@/lib/claude-code-preview/preview-tools/decisions')

const ask = {
  label: 'Ask to connect Notion',
  category: 'preference',
  question: 'Conectar o Notion?',
  body: 'Encontrei o Notion nos Mexerica Plugins.',
  options: ['Usar Mexerica Plugins', 'Tenho um MCP próprio'],
  mexericaConnect: { service: 'notion' },
}

async function askWith(ctx: Record<string, unknown>) {
  const module = decisionToolModule({
    publish: () => Promise.resolve(),
    runStreamId: async () => undefined,
  })

  return module.handlers({ userId: 'u1', teamId: 't1', sessionId: 'conv-1', ...ctx } as never)
    .request_user_decision!(ask)
}

test.each([
  ['the Desktop', { localTools: true }],
  ['a phone', { secretCard: true }],
  ['a channel', {}],
])('the Inbox record keeps the card and the plain question for %s', async (_where, ctx) => {
  Object.assign(config.byos, {
    mexericaChatConnect: true,
    mexericaComposioCatalog: true,
    composio: { ...config.byos.composio, apiKey: 'k' },
  })
  updates.length = 0
  const result = await askWith(ctx)

  expect(result.isError).not.toBe(true)
  expect(JSON.stringify(result)).toContain('Mexerica Plugins card below')
  expect(updates.at(-1)?.[1]).toMatchObject({
    $push: {
      inputRequests: {
        $each: [
          {
            category: 'preference',
            question: ask.question,
            body: ask.body,
            options: ask.options,
            mexericaConnect: { service: 'notion' },
          },
        ],
      },
    },
  })
})

test('with the flag off the card is refused and nothing is recorded', async () => {
  Object.assign(config.byos, { mexericaChatConnect: false })
  updates.length = 0
  const result = await askWith({ localTools: true })

  expect(result.isError).toBe(true)
  expect(updates).toHaveLength(0)
  const { mexericaConnect: _card, ...plain } = ask
  const old = await decisionToolModule({
    publish: () => Promise.resolve(),
    runStreamId: async () => undefined,
  }).handlers({ userId: 'u1', teamId: 't1', sessionId: 'conv-1', localTools: true } as never)
    .request_user_decision!(plain)

  expect(old.isError).not.toBe(true)
  expect(JSON.stringify(old)).not.toContain('Mexerica Plugins card')
  expect(updates.at(-1)?.[1]).not.toMatchObject({
    $push: { inputRequests: { $each: [{ mexericaConnect: expect.anything() }] } },
  })
})

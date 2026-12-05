import { afterAll, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'

import type * as dbActual from '@/lib/db'

useRedis({ redisEnabled: () => false, withRedis: async () => null })

const updates: Record<string, unknown>[][] = []
const proposalId = new ObjectId()
const proposal = {
  _id: proposalId,
  teamId: 't1',
  sessionId: 'conv-1',
  forUserId: 'u1',
  setting: 'bot.name',
  status: 'open',
  expiresAt: new Date(Date.now() + 60_000),
}

useDb({
  db: () => ({
    collection: (name: string) => ({
      updateOne: async (...args: Record<string, unknown>[]) => {
        updates.push(args)

        return { matchedCount: 1, modifiedCount: 1 }
      },
      findOne: async (filter: { _id?: ObjectId }) =>
        name === 'mexerica_chat_setting_proposals' && filter._id?.equals(proposalId)
          ? proposal
          : null,
      find: () => ({ toArray: async () => [] }),
      createIndex: async () => 'ok',
    }),
  }),
})
useIdentity({ getTeamMembership: async () => ({ role: 'member' }) })

const saved = { ...config.byos }

afterAll(() => {
  Object.assign(config.byos, saved)
})

const { decisionToolModule } = await import('@/lib/claude-code-preview/preview-tools/decisions')

const ask = {
  label: 'Ask to rename the Bot',
  category: 'preference',
  question: 'Renomear o Bot para Ajudante?',
  body: 'Antes: Old name. Depois: Ajudante.',
  options: ['Autorizar', 'Manter como está'],
  mexericaSettings: { proposalId: proposalId.toHexString() },
}

async function askWith(input: Record<string, unknown>, ctx: Record<string, unknown> = {}) {
  const module = decisionToolModule({
    publish: () => Promise.resolve(),
    runStreamId: () => Promise.resolve<string | undefined>(undefined),
  })

  return module.handlers({
    userId: 'u1',
    teamId: 't1',
    sessionId: 'conv-1',
    localTools: true,
    ...ctx,
  } as never).request_user_decision!(input)
}

test.each([
  ['the Desktop', { localTools: true }],
  ['a phone', { localTools: false, secretCard: true }],
])('the record keeps the settings card and the plain question for %s', async (_where, ctx) => {
  Object.assign(config.byos, { mexericaChatSettings: true })
  updates.length = 0
  const result = await askWith(ask, ctx)

  expect(result.isError).not.toBe(true)
  expect(JSON.stringify(result)).toContain('authorization card below')
  expect(updates.at(-1)?.[1]).toMatchObject({
    $push: {
      inputRequests: {
        $each: [
          {
            category: 'preference',
            question: ask.question,
            options: ask.options,
            mexericaSettings: { proposalId: proposalId.toHexString() },
          },
        ],
      },
    },
  })
})

test('a card for a proposal of another conversation is refused and nothing is recorded', async () => {
  Object.assign(config.byos, { mexericaChatSettings: true })
  updates.length = 0
  const result = await askWith(ask, { sessionId: 'conv-2' })

  expect(result.isError).toBe(true)
  expect(updates).toHaveLength(0)
})

test('with the flag off the card is refused and plain questions work as before', async () => {
  Object.assign(config.byos, { mexericaChatSettings: false })
  updates.length = 0
  const result = await askWith(ask)

  expect(result.isError).toBe(true)
  expect(updates).toHaveLength(0)
  const { mexericaSettings: _card, ...plain } = ask
  const old = await askWith(plain)

  expect(old.isError).not.toBe(true)
  expect(JSON.stringify(old)).not.toContain('authorization card')
})

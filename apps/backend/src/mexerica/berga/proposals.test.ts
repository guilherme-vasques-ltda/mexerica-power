import { beforeEach, expect, test } from 'bun:test'

import { useAgentBots } from '@/lib/test/doubles/agent-bots'
import { useDb } from '@/lib/test/doubles/db'

import type { Proposal } from './proposal-store'

const store = new Map<string, Proposal>()
const createdBots: unknown[] = []

useAgentBots({
  createBot: (...args: unknown[]) => {
    createdBots.push(args)

    return Promise.resolve({ sessionId: String(args[4]) }) as never
  },
})

useDb({
  db: () => ({
    collection: (name: string) => {
      if (name === 'mexerica_berga_proposals') {
        return {
          findOne: (filter: Record<string, unknown>) => {
            const id = filter._id as string | undefined

            if (!id) return Promise.resolve(null)
            const row = store.get(id)

            if (!row) return Promise.resolve(null)
            if (filter.teamId && row.teamId !== filter.teamId) return Promise.resolve(null)
            if (filter.userId && row.userId !== filter.userId) return Promise.resolve(null)

            return Promise.resolve(row)
          },
          countDocuments: (filter: Record<string, unknown>) => {
            let count = 0

            for (const row of store.values()) {
              if (typeof filter.teamId === 'string' && row.teamId !== filter.teamId) continue
              if (typeof filter.userId === 'string' && row.userId !== filter.userId) continue
              if (
                typeof filter.originSessionId === 'string' &&
                row.originSessionId !== filter.originSessionId
              )
                continue
              if (typeof filter.turnKey === 'string' && row.turnKey !== filter.turnKey) continue
              if (
                typeof filter['action.kind'] === 'string' &&
                row.action.kind !== filter['action.kind']
              )
                continue
              count += 1
            }

            return Promise.resolve(count)
          },
          findOneAndUpdate: (
            filter: Record<string, unknown>,
            update: { $setOnInsert?: Proposal; $set?: Partial<Proposal> },
            options?: { upsert?: boolean },
          ) => {
            const id = filter._id as string
            const existing = store.get(id)

            if (options?.upsert) {
              if (!existing && update.$setOnInsert) {
                const inserted = { ...update.$setOnInsert, _id: id }

                store.set(id, inserted)

                return Promise.resolve(inserted)
              }

              return Promise.resolve(existing ?? null)
            }
            if (!existing || existing.result !== undefined) return Promise.resolve(null)
            const next = { ...existing, ...(update.$set ?? {}) }

            store.set(id, next)

            return Promise.resolve(next)
          },
          updateOne: (
            filter: Record<string, unknown>,
            update: { $set?: Partial<Proposal>; $unset?: Record<string, string> },
          ) => {
            const row = store.get(filter._id as string)

            if (!row) return Promise.resolve({ matchedCount: 0 })
            const next: Proposal = { ...row, ...(update.$set ?? {}) }

            if (update.$unset) {
              const cleared = Object.fromEntries(
                Object.entries(next).filter(([key]) => !(key in update.$unset!)),
              ) as Proposal

              store.set(row._id, cleared)

              return Promise.resolve({ matchedCount: 1 })
            }
            store.set(row._id, next)

            return Promise.resolve({ matchedCount: 1 })
          },
        }
      }

      return { findOne: () => Promise.resolve(null) }
    },
  }),
})

const { noConversationCredentials } = await import('@/lib/agent/db/credential-access')
const { answerBergaProposal, MAX_BOT_PROPOSALS_PER_TURN, proposeBerga } =
  await import('./proposals')

const actor = { teamId: 'team-1', userId: 'user-1', sessionId: 'berga-1', locale: 'pt-BR' }

beforeEach(() => {
  store.clear()
  createdBots.length = 0
})

test('Berga can propose multiple distinct specialists in one turn with avatar and summary', async () => {
  const first = await proposeBerga(actor, 'turn-1', {
    kind: 'bot',
    name: 'Gentileza',
    role: 'Responde clientes com carinho e clareza.',
    avatar: 'gentileza',
    summary: 'Atendimento e orçamentos',
  })
  const second = await proposeBerga(actor, 'turn-1', {
    kind: 'bot',
    name: 'Agendrica',
    role: 'Organiza entregas e lembretes do dia.',
    avatar: 'agendrica',
    summary: 'Agenda e entregas',
  })

  expect(first.id).not.toBe(second.id)
  expect('avatar' in first ? first.avatar : undefined).toBe('gentileza')
  expect('summary' in first ? first.summary : undefined).toBe('Atendimento e orçamentos')
  expect('avatar' in second ? second.avatar : undefined).toBe('agendrica')

  // Exact idempotent retry for the same name in the same turn returns the existing proposal.
  const retry = await proposeBerga(actor, 'turn-1', {
    kind: 'bot',
    name: 'Gentileza',
    role: 'Responde clientes com carinho e clareza.',
    avatar: 'gentileza',
    summary: 'Atendimento e orçamentos',
  })

  expect(retry.id).toBe(first.id)

  // Different role for the same name (case-insensitive) in the same turn is rejected.
  await expect(
    proposeBerga(actor, 'turn-1', {
      kind: 'bot',
      name: 'gentileza',
      role: 'Instrução alterada',
    }),
  ).rejects.toThrow('Start a new turn for a different proposal.')
})

test('proposeBerga discards invalid avatars, enforces the 4-bot cap atomically under Promise.all, and allows idempotent retries at the cap', async () => {
  const sanitized = await proposeBerga(actor, 'turn-bad-avatar', {
    kind: 'bot',
    name: 'Inventado',
    role: 'Teste',
    avatar: 'not-a-real-avatar',
  })

  expect('avatar' in sanitized ? sanitized.avatar : undefined).toBeUndefined()

  const settled = await Promise.allSettled(
    Array.from({ length: MAX_BOT_PROPOSALS_PER_TURN + 2 }, (_, idx) =>
      proposeBerga(actor, 'turn-cap', {
        kind: 'bot',
        name: `Bot ${String(idx + 1)}`,
        role: `Role ${String(idx + 1)}`,
      }),
    ),
  )
  const ok = settled.filter((r) => r.status === 'fulfilled')
  const failed = settled.filter((r) => r.status === 'rejected')

  expect(ok).toHaveLength(MAX_BOT_PROPOSALS_PER_TURN)
  expect(failed).toHaveLength(2)

  // Retrying an already-proposed Bot when at the per-turn cap succeeds idempotently.
  const firstFulfilled = (ok[0] as PromiseFulfilledResult<{ id: string; name: string }>).value
  const index = firstFulfilled.name.replace('Bot ', '')
  const retry = await proposeBerga(actor, 'turn-cap', {
    kind: 'bot',
    name: firstFulfilled.name,
    role: `Role ${index}`,
  })

  expect(retry.id).toBe(firstFulfilled.id)
})

test('approving a bot proposal creates it with bypass=false, chosen avatar and empty credentials', async () => {
  const proposed = await proposeBerga(actor, 'turn-approve', {
    kind: 'bot',
    name: 'Gentileza',
    role: 'Atende clientes sem enviar sem aprovação.',
    avatar: 'gentileza',
    summary: 'Atendimento ao cliente',
  })

  const receipt = await answerBergaProposal(
    { teamId: actor.teamId, userId: actor.userId },
    proposed.id,
    true,
  )

  expect(receipt.sessionId).toBeTruthy()
  expect(createdBots).toHaveLength(1)
  const [userId, teamId, bypass, input, sessionId] = createdBots[0] as [
    string,
    string,
    boolean,
    Record<string, unknown>,
    string,
  ]

  expect(userId).toBe(actor.userId)
  expect(teamId).toBe(actor.teamId)
  expect(bypass).toBe(false)
  expect(sessionId).toBe(receipt.sessionId!)
  expect(input.title).toBe('Gentileza')
  expect(input.avatar).toBe('gentileza')
  expect(input.source).toEqual({ via: 'new_bot' })
  expect(input.credentialAccess).toEqual({
    ...noConversationCredentials(actor.userId),
    updatedAt: expect.any(Date) as unknown as Date,
  })
})

test('handoff proposal ID stays unchanged and does not count against the bot cap', async () => {
  const { proposalIdFor } = await import('./proposal-store')
  const { createHash } = await import('node:crypto')
  const expected = createHash('sha256')
    .update(JSON.stringify([actor.teamId, actor.userId, actor.sessionId, 'turn-h', 'handoff']))
    .digest('hex')

  expect(
    proposalIdFor(
      { teamId: actor.teamId, userId: actor.userId },
      actor.sessionId,
      'turn-h',
      { kind: 'handoff', botId: 'bot-9', title: 'Task', prompt: 'Do it' },
      'Vendoca',
    ),
  ).toBe(expected)
})

import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

// The memory tools as a turn gets them (MEP-716).
const inserts: unknown[] = []
const target = { _id: new ObjectId(), ownerUserId: 'u', text: 'old' }
let storedOrigin = 'human'

useDb({
  db: () =>
    ({
      collection: (name: string) => ({
        findOne: async (query: { _id?: ObjectId }) =>
          name === 'agent_memories' && target._id.equals(query._id) ? target : null,
        insertOne: async (doc: unknown) => {
          inserts.push(doc)

          return { insertedId: 'new' }
        },
        updateOne: async () => ({ matchedCount: 1, modifiedCount: 1 }),
        find: () => ({
          // The store checks the origin on the visible revision inside the write transaction.
          toArray: async () =>
            name === 'agent_memories' ? [{ ...target, origin: storedOrigin }] : [],
          sort: () => ({ limit: () => ({ toArray: async () => [] }) }),
        }),
        countDocuments: async () => 0,
      }),
    }) as never,
  withTransaction: (body: (session: never) => Promise<unknown>) => body({} as never),
})

const { guardedMemoryTools } = await import('@/lib/claude-code-preview/preview-tools/memory-guard')
const { createSaveMemoryTool } = await import('@/lib/agent/memory-native/tools-save')

function provider() {
  const calls: unknown[] = []
  const execute = async (input: unknown) => {
    calls.push(input)

    return { ok: true, scope: 'personal', memoryId: 'm1' }
  }

  return {
    calls,
    provider: {
      tools: {
        create: () => ({
          save_memory: { description: '', inputSchema: {}, execute },
          memory_get: { description: '', inputSchema: {}, execute },
        }),
      },
    } as never,
  }
}

const ctx = {
  userId: 'u',
  teamId: 't',
  conversationId: 'c',
  observer: { saved() {}, fetched() {}, searched() {} },
  getActivePlanId: async () => null,
}
const save = { scope: 'personal', text: 'x', title: 'x', keywords: ['x'] }

describe('the memory tools refuse a direct write in an unattended turn', () => {
  test('a trigger turn cannot save, and the provider never hears of it', async () => {
    const { calls, provider: p } = provider()
    const tools = guardedMemoryTools(
      'native',
      p,
      ctx,
      async () => 'private',
      async () => {},
      'turn',
      { origin: 'trigger', human: false },
    )
    const result = (await tools.save_memory!.execute!(save, {} as never)) as {
      ok: boolean
      error?: string
    }

    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/propos/i)
    expect(calls).toEqual([])
  })

  test('a turn with no origin is treated as unattended', async () => {
    const { calls, provider: p } = provider()
    const tools = guardedMemoryTools(
      'native',
      p,
      ctx,
      async () => 'private',
      async () => {},
      'turn',
    )

    expect(((await tools.save_memory!.execute!(save, {} as never)) as { ok: boolean }).ok).toBe(
      false,
    )
    expect(calls).toEqual([])
  })

  test('a delegated turn, stamped user but not a person’s, cannot save', async () => {
    const { calls, provider: p } = provider()
    const tools = guardedMemoryTools(
      'native',
      p,
      ctx,
      async () => 'private',
      async () => {},
      'turn',
      {
        origin: 'user',
        human: false,
      },
    )

    expect(((await tools.save_memory!.execute!(save, {} as never)) as { ok: boolean }).ok).toBe(
      false,
    )
    expect(calls).toEqual([])
  })

  test('a person’s turn saves as before, and reading stays open to unattended turns', async () => {
    const attended = provider()
    const user = guardedMemoryTools(
      'native',
      attended.provider,
      ctx,
      async () => 'private',
      async () => {},
      'turn',
      { origin: 'user', human: true },
    )

    expect(await user.save_memory!.execute!(save, {} as never)).toEqual({
      ok: true,
      scope: 'personal',
      memoryId: 'm1',
    })
    const unattended = provider()
    const trigger = guardedMemoryTools(
      'native',
      unattended.provider,
      ctx,
      async () => 'private',
      async () => {},
      'turn',
      { origin: 'trigger', human: false },
    )

    await trigger.memory_get!.execute!({ memoryId: 'm1' }, {} as never)
    expect(unattended.calls).toHaveLength(1)
  })
})

describe('the owner’s own post in their private chat with a Bot counts as their turn', () => {
  const run = (ownerPost: () => Promise<boolean>, audience: 'private' | 'team' = 'private') => {
    const p = provider()
    const tools = guardedMemoryTools(
      'native',
      p.provider,
      ctx,
      async () => audience,
      async () => {},
      'turn',
      { origin: 'trigger', human: false, ownerPost },
    )

    return { calls: p.calls, save: () => tools.save_memory!.execute!(save, {} as never) }
  }

  test('a trigger turn the server proved is the owner’s post saves', async () => {
    const { calls, save: execute } = run(async () => true)

    expect(await execute()).toEqual({ ok: true, scope: 'personal', memoryId: 'm1' })
    expect(calls).toHaveLength(1)
  })

  test('without that proof, or when the proof fails, it is still refused', async () => {
    for (const ownerPost of [
      async () => false,
      async () => {
        throw new Error('db down')
      },
    ]) {
      const { calls, save: execute } = run(ownerPost)

      expect(((await execute()) as { ok: boolean }).ok).toBe(false)
      expect(calls).toEqual([])
    }
  })

  test('a proof revoked before the write stops it', async () => {
    let checks = 0
    const { calls, save: execute } = run(async () => ++checks === 1)

    expect(((await execute()) as { ok: boolean }).ok).toBe(false)
    expect(checks).toBe(2)
    expect(calls).toEqual([])
  })

  test('an audience that leaves the private chat before the write stops it', async () => {
    const p = provider()
    let reads = 0
    const tools = guardedMemoryTools(
      'native',
      p.provider,
      ctx,
      async () => (++reads === 1 ? 'private' : null),
      async () => {},
      'turn',
      { origin: 'trigger', human: false, ownerPost: async () => true },
    )

    expect(((await tools.save_memory!.execute!(save, {} as never)) as { ok: boolean }).ok).toBe(
      false,
    )
    expect(p.calls).toEqual([])
  })

  test('a person’s own turn never needs the proof', async () => {
    const p = provider()
    let checks = 0
    const tools = guardedMemoryTools(
      'native',
      p.provider,
      ctx,
      async () => 'private',
      async () => {},
      'turn',
      {
        origin: 'user',
        human: true,
        ownerPost: async () => {
          checks++

          return false
        },
      },
    )

    expect(((await tools.save_memory!.execute!(save, {} as never)) as { ok: boolean }).ok).toBe(
      true,
    )
    expect(checks).toBe(0)
  })

  test('the proof does not open a group audience', async () => {
    const { calls, save: execute } = run(async () => true, 'team')

    expect(((await execute()) as { ok: boolean }).ok).toBe(false)
    expect(calls).toEqual([])
  })
})

describe('save_memory never replaces what the owner wrote', () => {
  test.each(['human', 'review'])(
    'superseding a %s memory is refused by the store',
    async (origin) => {
      storedOrigin = origin
      inserts.length = 0
      const tool = createSaveMemoryTool({ userId: 'u', teamId: 't', conversationId: 'c' })
      const result = (await tool.execute!(
        {
          ...save,
          label: 'x',
          tags: [],
          type: 'fact',
          supersedes: target._id.toHexString(),
        } as never,
        {} as never,
      )) as { ok: boolean; error?: string }

      expect(result.ok).toBe(false)
      expect(result.error).toMatch(/owner/i)
      expect(inserts).toEqual([])
    },
  )
})

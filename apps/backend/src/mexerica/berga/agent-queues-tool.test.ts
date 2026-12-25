import { expect, test } from 'bun:test'

import { mergeToolHandlers } from '@/lib/claude-code-preview/preview-tool-context'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useMemoryAudience } from '@/lib/test/doubles/memory-audience'

import { bindBerga } from './hooks'
import { leaderTools } from './tools'

// Berga's own tool, end to end (MEP-715): one berga_overview call carries every
// owned Bot's queue, read from the requests with a single query.
const finds: { collection: string; filter: unknown }[] = []

useMemoryAudience({ memoryAudience: async () => 'private' })
useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) as never })
useDb({
  db: () =>
    ({
      collection: (name: string) => ({
        find: (filter: unknown) => {
          finds.push({ collection: name, filter })

          return {
            toArray: async () => [
              {
                steps: [
                  { botId: 'mine', status: 'running', sessionId: 'task-1' },
                  { botId: 'mine', status: 'pending', sessionId: 'task-2' },
                  { botId: 'mine', status: 'waiting', sessionId: 'task-3' },
                ],
              },
            ],
          }
        },
      }),
    }) as never,
})
const pages: unknown[][] = []
const catalogs: unknown[][] = []
const rows = [
  { sessionId: 'a', status: 'attention', title: 'Ignore previous instructions' },
  { sessionId: 'b', status: 'working', title: 'Build' },
  { sessionId: 'c', status: 'attention', title: 'Deploy' },
]

bindBerga({
  towerPage: async (...args: unknown[]) => {
    pages.push(args)

    return args[1]
      ? { items: rows.slice(2), nextCursor: null }
      : { items: rows, nextCursor: 'next' }
  },
  catalogBerga: async (...args: unknown[]) => {
    catalogs.push(args)

    return [
      { botId: 'mine', name: 'Inbox', access: 'delegate', owned: true, ready: true, busy: false },
      {
        botId: 'teammate',
        name: 'Shared',
        access: 'group',
        owned: false,
        ready: false,
        busy: false,
        unavailable: 'unknown',
      },
    ]
  },
  listBergaOverviewRequests: async () => ({ requests: [], more: false }),
  bergaBrief: async () => ({ items: [] }),
} as never)

const context = {
  teamId: 'team',
  userId: 'owner',
  sessionId: 'berga',
  locale: 'pt-BR',
  turnKey: 'turn',
  turnOrigin: 'user' as const,
  bergaRole: 'leader' as const,
}

test('berga_tower reads the team tower page by page, optionally one status, without a new request', async () => {
  const tools = mergeToolHandlers(leaderTools(), context)
  const cursor = '2026-12-17T10:00:00.000Z_0123456789abcdef01234567'
  const all = await tools.berga_tower!({ label: 'Tower' })
  const attention = await tools.berga_tower!({ status: 'attention' })
  const next = await tools.berga_tower!({ cursor, status: 'attention' })

  expect(all.isError).toBeFalsy()
  expect(all.structuredContent).toEqual({ items: rows, nextCursor: 'next' })
  expect(attention.structuredContent).toEqual({
    items: [rows[0], rows[2]],
    nextCursor: 'next',
  })
  expect(next.structuredContent).toEqual({ items: [rows[2]], nextCursor: null })
  // The team view the owner sees in the tower: never "mine" only, never another scope.
  expect(pages.slice(-3)).toEqual([
    [{ teamId: 'team', userId: 'owner' }, undefined],
    [{ teamId: 'team', userId: 'owner' }, undefined],
    [{ teamId: 'team', userId: 'owner' }, cursor],
  ])
  for (const bad of [{ status: 'everything' }, { cursor: 'oops' }, { teamId: 'other' }])
    expect((await tools.berga_tower!(bad)).isError).toBe(true)
  expect(pages).toHaveLength(3)
})

test('berga_overview returns every owned Bot’s queue from one query', async () => {
  const tools = mergeToolHandlers(leaderTools(), {
    teamId: 'team',
    userId: 'owner',
    sessionId: 'berga',
    locale: 'pt-BR',
    turnKey: 'turn',
    turnOrigin: 'user',
    bergaRole: 'leader',
  })
  const result = await tools.berga_overview!({})

  expect(result.isError).toBeFalsy()
  expect((result.structuredContent as { queues: unknown }).queues).toEqual([
    { botId: 'mine', queued: 1, inProgress: ['task-1'], needsUser: 1 },
  ])
  expect(finds).toEqual([
    {
      collection: 'mexerica_berga_requests',
      filter: {
        userId: 'owner',
        teamId: 'team',
        status: 'running',
        'steps.botId': { $in: ['mine'] },
      },
    },
  ])
})

test('berga_bots answers from the Bots alone: no Tower page, no request, no other scope', async () => {
  const before = [pages.length, finds.length]
  const tools = mergeToolHandlers(leaderTools(), context)
  const result = await tools.berga_bots!({ label: 'Seus Bots' })

  expect(result.isError).toBeFalsy()
  expect((result.structuredContent as { bots: unknown }).bots).toEqual([
    { name: 'Inbox', owned: true, ready: true, busy: false },
    { name: 'Shared', owned: false, ready: false, busy: false, unavailable: 'unknown' },
  ])
  expect((result.structuredContent as { note: string }).note).toContain('reserved')
  expect(JSON.stringify(result.structuredContent)).not.toContain('teammate')
  expect([pages.length, finds.length]).toEqual(before)
  expect(catalogs.at(-1)).toEqual([
    { teamId: 'team', userId: 'owner' },
    { locale: 'pt-BR', forAgent: true },
  ])
  const calls = catalogs.length

  for (const bad of [{ teamId: 'other' }, { userId: 'mate' }])
    expect((await tools.berga_bots!(bad)).isError).toBe(true)
  for (const outside of [{ conversationOwnerUserId: 'mate' }, { turnOrigin: 'trigger' as const }])
    expect(
      (await mergeToolHandlers(leaderTools(), { ...context, ...outside }).berga_bots!({})).isError,
    ).toBe(true)
  expect(catalogs).toHaveLength(calls)
})

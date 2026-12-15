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
bindBerga({
  towerPage: async () => ({ items: [], nextCursor: undefined }),
  catalogBerga: async () => [
    { botId: 'mine', name: 'Inbox', access: 'delegate' },
    { botId: 'teammate', name: 'Shared', access: 'group' },
  ],
  listBergaOverviewRequests: async () => ({ requests: [], more: false }),
  bergaBrief: async () => ({ items: [] }),
} as never)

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

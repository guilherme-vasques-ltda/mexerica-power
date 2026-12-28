import { beforeEach, expect, mock, test } from 'bun:test'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

let privateConversation = true
let signedOwnerPost = false
let scheduledByOwner = false
let membership = true
let revokeOnRead = false
let filters: unknown[] = []
const raw = {
  name: 'Review stock',
  cronExpression: '0 9 * * *',
  timeZone: 'UTC',
  webhookSecret: 'no-secret-in-result',
  messageTemplate: 'no-instructions-in-result',
}

void mock.module('@/lib/identity', () => ({
  getTeamMembership: () => Promise.resolve(membership ? { role: 'EDITOR' } : null),
}))
void mock.module('@/mexerica/scheduled-gate/reads/destination', () => ({
  liveOwnerReadsAlone: () => Promise.resolve(privateConversation),
}))
void mock.module('@/mexerica/memory-control/owner-dm-turn', () => ({
  ownerDmTurn: () => Promise.resolve(signedOwnerPost),
}))
void mock.module('@/lib/agent/trigger-db', () => ({
  agentTriggers: () => ({
    findOne: (query: unknown) => {
      filters.push(query)

      return Promise.resolve(scheduledByOwner ? { _id: 'made' } : null)
    },
    find: (query: unknown) => {
      filters.push(query)

      return {
        limit: () => ({
          toArray: () => {
            if (revokeOnRead) privateConversation = false

            return Promise.resolve([raw])
          },
        }),
      }
    },
  }),
}))

const { projectAgenda, routineAgendaModule } = await import('./tools')
const ctx: PreviewToolContext = {
  userId: 'ana',
  teamId: 'team',
  sessionId: 'bot',
  turnKey: 'active',
  locale: 'en',
  turnOrigin: 'trigger',
}
const invoke = (override: Partial<PreviewToolContext> = {}) =>
  routineAgendaModule().handlers({ ...ctx, ...override }).read_automation_agenda!({})

beforeEach(() => {
  privateConversation = true
  signedOwnerPost = false
  scheduledByOwner = false
  membership = true
  revokeOnRead = false
  filters = []
})

test('the next fresh time is kept, with only the fields shown in the agenda', () => {
  const now = new Date('2026-12-28T00:00:00Z')
  const expired = { ...raw, expiresAt: now, name: 'Expired' }
  const invalid = { ...raw, cronExpression: 'broken', name: 'Bad schedule' }
  const later = { ...raw, cronExpression: '0 13 * * *', name: 'Send summary' }

  expect(projectAgenda([later, expired, invalid, raw], now)).toEqual([
    { name: 'Review stock', nextAt: '2026-12-28T09:00:00.000Z', timeZone: 'UTC' },
    { name: 'Send summary', nextAt: '2026-12-28T13:00:00.000Z', timeZone: 'UTC' },
  ])
})

test('only the right account, private destination and confirmed scheduled read can get data', async () => {
  const refused = await invoke()

  expect(refused.isError).toBe(true)
  scheduledByOwner = true
  const granted = await invoke()
  const text = JSON.stringify(granted)

  expect(granted.isError).not.toBe(true)
  expect(text).toContain('Review stock')
  expect(text).not.toContain('no-secret-in-result')
  expect(text).not.toContain('no-instructions-in-result')
  expect(filters).toContainEqual({
    teamId: 'team',
    userId: 'ana',
    triggerType: 'cron',
    enabled: true,
  })
  expect((await invoke({ conversationOwnerUserId: 'other' })).isError).toBe(true)
  membership = false
  expect((await invoke()).isError).toBe(true)
})

test('refuses to return an agenda if privacy changes during the read', async () => {
  signedOwnerPost = true
  revokeOnRead = true
  const reply = await invoke()

  expect(reply.isError).toBe(true)
  expect(JSON.stringify(reply)).not.toContain('Review stock')
})

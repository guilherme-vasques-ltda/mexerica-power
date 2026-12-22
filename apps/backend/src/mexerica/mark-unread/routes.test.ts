import { afterAll, beforeEach, expect, mock, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

const marked: unknown[][] = []
const badges: string[] = []
let state: object | null = { activitySeq: 1, readSeq: 0, unread: true, readMarkVersion: 1 }

void mock.module('./service', () => ({
  markConversationUnread: async (...args: unknown[]) => {
    marked.push(args)

    return state
  },
}))
void mock.module('@/lib/push/notify-entry', () => ({
  notifyBadgeChanged: (userId: string) => badges.push(userId),
}))

const { createMarkUnreadRoutes } = await import('./routes')
const app = new Hono<{ Variables: { userId: string } }>()

app.onError((error, c) => c.json({}, error instanceof AppError ? (error.status as 400) : 500))
app.use(async (c, next) => {
  c.set('userId', 'me')
  await next()
})
app.route(
  '/',
  createMarkUnreadRoutes(async (_c, teamId) => teamId),
)
const post = (body: unknown) =>
  app.request('/conversations/s/unread', { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  marked.length = 0
  badges.length = 0
})
afterAll(() => mock.restore())

test('marks for the caller, with or without a reply, and only their badge changes', async () => {
  expect((await post({ teamId: 't', messageId: 'reply' })).status).toBe(200)
  expect(await (await post({ teamId: 't' })).json()).toEqual(state)
  expect(marked).toEqual([
    ['s', 'me', 't', 'reply'],
    ['s', 'me', 't', undefined],
  ])
  expect(badges).toEqual(['me', 'me'])
})

test('refuses a malformed body, and one they may not read is not found', async () => {
  expect((await post({ messageId: 7 })).status).toBe(400)
  expect(marked).toEqual([])
  state = null
  expect((await post({ teamId: 't' })).status).toBe(404)
  expect(badges).toEqual([])
})

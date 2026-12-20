import { describe, expect, test } from 'bun:test'

import { getConversations } from '@/lib/agent/db/conversations-list'
import { mapUser, users } from '@/lib/identity/shared'
import { useAuthMiddleware } from '@/lib/test/doubles/auth-middleware'
import { auth } from '@/routes/auth'

import { taskCompletionListing } from './list'

import {
  deliver,
  mergedAt,
  old,
  owner,
  route,
  task,
  teamId,
  userId,
  prepareFixture,
} from './merge-test-fixture'

const enabled = Boolean(process.env.TEST_MONGODB_URI)

describe.skipIf(!enabled)('automatic completion protocol versions', () => {
  if (enabled) {
    prepareFixture()
    useAuthMiddleware({
      requireAuth: async (c, next) => {
        if (!c.req.header('viewer')) return c.json({}, 401)
        const account = await users().findOne({ _id: owner })

        c.set('userId', userId)
        c.set('user', mapUser(account!))

        return next()
      },
    })
  }
  const profile = (query = '', input?: unknown) =>
    auth.request(`/me${query}`, {
      method: input ? 'PATCH' : 'GET',
      headers: { viewer: 'fixture' },
      ...(input ? { body: JSON.stringify(input) } : {}),
    })

  test('only opt-in reads announce support, and a legacy profile write preserves the setting', async () => {
    expect((await auth.request('/me?taskCompletion=true')).status).toBe(401)
    expect(await (await profile()).json()).not.toHaveProperty('automaticTaskCompletion')
    expect(await (await profile('?taskCompletion=true')).json()).toHaveProperty(
      'automaticTaskCompletion',
      true,
    )
    expect(await (await profile('', { automaticTaskCompletion: false })).json()).toEqual({
      automaticTaskCompletion: false,
    })
    expect((await profile('', { name: 'Member', username: userId, avatarURL: '' })).status).toBe(
      200,
    )
    expect(await (await profile('?taskCompletion=true')).json()).toHaveProperty(
      'automaticTaskCompletion',
      false,
    )
  })

  test('legacy lists and manual lifecycle still work, opted-in pagination skips settled rows', async () => {
    const hidden = await task({ lastActiveAt: new Date(Date.parse(mergedAt) - 1_000) })
    const older = await task({ linkedResources: [] })
    const oldest = await task({ lastActiveAt: new Date(+old - 1), linkedResources: [] })

    await deliver()

    const options = { teamId, limit: 1, archived: 'exclude', lifecycle: 'active' } as const
    const legacy = await getConversations(userId, options)
    const optedIn = await getConversations(userId, {
      ...options,
      taskCompletion: taskCompletionListing,
    })

    expect(legacy.conversations.map(({ sessionId }) => sessionId)).toEqual([hidden])
    expect(optedIn.conversations.map(({ sessionId }) => sessionId)).toEqual([older])
    expect(optedIn.hasMore).toBe(true)
    expect(optedIn.nextCursor).not.toBeNull()
    const next = await getConversations(userId, {
      ...options,
      cursor: optedIn.nextCursor!,
      taskCompletion: taskCompletionListing,
    })

    expect(next.conversations.map(({ sessionId }) => sessionId)).toEqual([oldest])
    expect(next.hasMore).toBe(false)
    expect((await route(older, userId, { state: 'settled' })).status).toBe(200)
    const manuallySettled = await getConversations(userId, { ...options, lifecycle: 'settled' })

    expect(manuallySettled.conversations.map(({ sessionId }) => sessionId)).toEqual([older])
  })
})

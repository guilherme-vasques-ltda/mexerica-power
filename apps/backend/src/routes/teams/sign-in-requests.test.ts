import { expect, spyOn, test } from 'bun:test'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import * as manageAccess from '@/lib/agent/devices/manage-access'
import * as signInSettle from '@/lib/agent/sign-in-settle'
import { useDb } from '@/lib/test/doubles/db'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

// No computer of that id is shared with the team.
useDb({ db: () => ({ collection: () => ({ findOne: async () => null }) }) })

async function settling(runtimeId: string) {
  const { Hono } = await import('hono')
  const { registerSignInRequestRoutes } = await import('./sign-in-requests')
  const settle = spyOn(signInSettle, 'settleSignInRequests').mockResolvedValue(0)
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.use('*', async (c, next) => {
    c.set('teamRole', 'ADMINISTRATOR')
    c.set('teamId', 'team-1')
    c.set('userId', 'admin')
    await next()
  })
  app.onError((error, c) =>
    c.body(null, (error as { status?: ContentfulStatusCode }).status ?? 500),
  )
  registerSignInRequestRoutes(app)
  const { status } = await app.request(`/agent-runtimes/${runtimeId}/sign-in-requests`, {
    method: 'DELETE',
  })
  const settled = settle.mock.calls.length

  settle.mockRestore()

  return { status, settled }
}

const codexOf = (userId: string) =>
  localRuntimeId({ userId, deviceId: 'their-mac', provider: 'codex' })

test('a sign-in settles only for an agent of this team', async () => {
  expect(await settling(codexOf('someone'))).toEqual({ status: 404, settled: 0 })
})

test('a sign-in settles though its computer went offline', async () => {
  const access = spyOn(manageAccess, 'requireAgentSignInAccess').mockResolvedValue({
    userId: 'owner',
    deviceId: 'their-mac',
  } as Awaited<ReturnType<typeof manageAccess.requireAgentSignInAccess>>)

  expect(await settling(codexOf('owner'))).toEqual({ status: 204, settled: 1 })
  expect(await settling(codexOf('someone'))).toEqual({ status: 404, settled: 0 })
  access.mockRestore()
})

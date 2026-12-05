import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { personOnly } from './routes'

import type { AuthVariables } from '@/middleware/auth/types'

async function status(vars: Partial<AuthVariables>) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.onError(errorHandler)
  app.delete('/x', (c) => {
    for (const [key, value] of Object.entries(vars))
      c.set(key as keyof AuthVariables, value as never)
    personOnly(c)

    return c.json({ ok: true })
  })

  const response = await app.request('/x', { method: 'DELETE' })

  return response.status
}

test('deleting for good needs a person signed in to the app, never a token a bot may hold', async () => {
  expect(await status({ sessionId: 'sign-in' })).toBe(200)
  expect(await status({})).toBe(403)
  expect(await status({ agentRun: true })).toBe(403)
  expect(
    await status({
      sessionId: 'sign-in',
      cliToken: { kind: 'personal' } as AuthVariables['cliToken'],
    }),
  ).toBe(403)
  expect(await status({ cliToken: { kind: 'agent' } as AuthVariables['cliToken'] })).toBe(403)
  expect(await status({ sessionId: 'sign-in', previewConversationOwnerUserId: 'u' })).toBe(403)
})

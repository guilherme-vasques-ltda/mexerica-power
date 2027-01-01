import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'

import { assertPlanAllows, planFirstGate, planReads } from './gate'

const SERVER = '64b1f5c2e4b0a1d2c3e4f5a6'

function app(locked: boolean, signedIn = false) {
  const teamScoped = new Hono()
  const root = new Hono<{ Variables: { sessionId: string } }>()

  root.onError(errorHandler as never)
  root.use('*', async (c, next) => {
    if (signedIn) c.set('sessionId', 'sign-in')
    await next()
  })
  teamScoped.use(
    '*',
    planFirstGate(() => Promise.resolve(locked)),
  )
  teamScoped.all('*', (c) => c.text('ok'))
  root.route('/agent-sessions/:sessionId/teams/:teamId', teamScoped)

  return async (path: string) =>
    (await root.request(`/agent-sessions/s1/teams/t1/${path}`, { method: 'POST' })).status
}

describe('the requests of an Agent whose plan waits', () => {
  test.each(['mcp', 'selected-credentials', 'aws-accounts/a/credentials', 'mcp-servers/catalog'])(
    '%s is refused',
    async (path) => {
      expect(await app(true)(path)).toBe(403)
      expect(await app(false)(path)).toBe(200)
    },
  )

  test.each(['mcp-tools', `mcp-servers/${SERVER}`, 'official-mcp/notion/a1'])(
    '%s reaches its own check',
    async (path) => {
      expect(await app(true)(path)).toBe(200)
    },
  )

  test('the person is not held by it', async () => {
    expect(await app(true, true)('file-transfers')).toBe(200)
  })

  test('a connector call passes only as a read', async () => {
    const locked = () => Promise.resolve(true)

    await assertPlanAllows('s1', true, locked)
    await expect(assertPlanAllows('s1', false, locked)).rejects.toBeInstanceOf(AppError)
    await assertPlanAllows('s1', false, () => Promise.resolve(false))
  })

  test('a read that hands a key out does not count as one', () => {
    expect(planReads('GET', '/personal-credentials')).toBe(true)
    expect(planReads('POST', '/personal-credentials')).toBe(false)
    for (const path of [
      '/personal-credentials/a/token',
      '/github-installations/1/token',
      '/notion-integrations/a/credentials',
    ])
      expect(planReads('GET', path)).toBe(false)
  })
})

import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { createAgentExchangeRoutes } from './routes'

function app(variables: Record<string, unknown>, enabled = true) {
  const asked: string[] = []
  const root = new Hono<{ Variables: Record<string, unknown> }>()

  root.use('*', async (c, next) => {
    for (const [key, value] of Object.entries({ team: { id: 'loja' }, ...variables }))
      c.set(key, value)
    await next()
  })
  root.route(
    '/x',
    createAgentExchangeRoutes({
      enabled: () => enabled,
      read: (scope, one, other) => {
        asked.push(`${scope.teamId}/${scope.userId}/${one}/${other}`)

        return Promise.resolve(other === 'b' ? { conversations: [], entries: [] } : null)
      },
    }) as never,
  )

  return { asked, get: (path: string) => root.request(`/x${path}`) }
}

const person = { userId: 'dona', sessionId: 'login' }

test('a signed-in person reads with their own team and account, never cached', async () => {
  const it = app(person)
  const response = await it.get('/a/b')

  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(it.asked).toEqual(['loja/dona/a/b'])
  expect((await it.get('/a/escondida')).status).toBe(404)
  expect((await it.get('/capability')).status).toBe(200)
})

test('switched off, or asked by an agent or a token, it is not there', async () => {
  for (const [variables, enabled] of [
    [person, false],
    [{ ...person, agentRun: true }, true],
    [{ ...person, cliToken: {} }, true],
    [{ userId: 'dona' }, true],
  ] as const) {
    const it = app(variables, enabled)

    expect((await it.get('/capability')).status).toBe(404)
    expect((await it.get('/a/b')).status).toBe(404)
    expect(it.asked).toEqual([])
  }
})

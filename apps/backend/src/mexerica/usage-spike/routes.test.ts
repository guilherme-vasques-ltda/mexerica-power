import { expect, mock, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { createUsageSpikeRoutes } from './routes'
import { noteUsageRecorded } from './service'

import type { UsageSpikeView } from './service'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const view: UsageSpikeView = { enabled: true, notice: null }

function routes({ auth = {}, on = true, saved = true } = {}) {
  const deps = {
    read: mock(async (..._args: unknown[]) => view),
    save: mock(async (..._args: unknown[]) => saved),
    claim: mock(async (..._args: unknown[]) => true),
    terminal: mock(async (..._args: unknown[]) => ({ title: 'Far above', body: 'Estimate' })),
  }
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId', 'ana')
    c.set('teamId', 'team')
    c.set('teamRole', 'VIEWER')
    for (const [key, value] of Object.entries(auth))
      c.set(key as keyof TeamAuthVariables, value as never)
    await next()
  })
  app.route(
    '/',
    createUsageSpikeRoutes(deps, () => on),
  )
  const send = (method: string, path: string, body: unknown) =>
    app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  return { deps, app, send }
}

test('any member reads and changes only their own', async () => {
  const { deps, app, send } = routes()

  expect(await (await app.request('/?timeZone=America/Sao_Paulo&userId=bia')).json()).toEqual(view)
  expect(deps.read.mock.calls[0]?.[0]).toEqual({
    userId: 'ana',
    teamId: 'team',
    teamRole: 'VIEWER',
  })
  expect(await (await send('PUT', '/', { enabled: false })).json()).toEqual({ enabled: false })
  expect(deps.save.mock.calls[0]).toEqual(['ana', { enabled: false }])
  expect(await (await send('POST', '/shown', { day: '2026-12-22' })).json()).toEqual({
    claimed: true,
  })
  expect(deps.claim.mock.calls[0]).toEqual(['ana', 'team', '2026-12-22'])
})

test('refuses an unknown time zone and malformed bodies', async () => {
  const { deps, app, send } = routes()

  expect((await app.request('/')).status).toBe(400)
  expect((await app.request('/?timeZone=Mars/Olympus')).status).toBe(400)
  expect((await send('PUT', '/', { enabled: false, userId: 'bia' })).status).toBe(400)
  expect((await send('POST', '/shown', { day: 'today' })).status).toBe(400)
  expect(deps.read).not.toHaveBeenCalled()
  expect(deps.save).not.toHaveBeenCalled()
})

test('is absent when off, for a Bot’s run and for the CLI, and for a closing account', async () => {
  for (const options of [{ on: false }, { auth: { agentRun: {} } }, { auth: { cliToken: {} } }])
    expect((await routes(options).app.request('/?timeZone=UTC')).status).toBe(404)
  expect((await routes({ saved: false }).send('PUT', '/', { enabled: true })).status).toBe(404)
})

test('the CLI signed in as the person takes the notice and nothing else; a Bot’s token takes none', async () => {
  const personal = routes({ auth: { cliToken: { kind: 'personal' } } })
  const body = { language: 'pt-BR' }

  expect(await (await personal.send('POST', '/terminal', body)).json()).toEqual({
    notice: { title: 'Far above', body: 'Estimate' },
  })
  expect(personal.deps.terminal.mock.calls[0]).toEqual([
    { userId: 'ana', teamId: 'team', teamRole: 'VIEWER' },
    'pt-BR',
  ])
  expect((await personal.send('PUT', '/', { enabled: false })).status).toBe(404)
  expect((await personal.send('POST', '/shown', { day: '2026-12-22' })).status).toBe(404)
  expect((await personal.send('POST', '/terminal', { ...body, userId: 'bia' })).status).toBe(400)
  for (const options of [
    { on: false },
    { auth: { cliToken: { kind: 'agent' } } },
    { auth: { agentRun: {} } },
  ])
    expect((await routes(options).send('POST', '/terminal', body)).status).toBe(404)
})

test('a check that throws or fails never reaches the turn, and counts for who sent it', async () => {
  const turn = { teamId: 'team', userId: 'a'.repeat(24), actorUserId: 'b'.repeat(24) }
  const failing = mock(async (..._args: unknown[]): Promise<void> => {
    await Promise.resolve()
    throw new Error('down')
  })
  const throwing = mock((..._args: unknown[]): Promise<void> => {
    throw new Error('down')
  })

  expect(noteUsageRecorded(turn, failing)).toBeUndefined()
  expect(noteUsageRecorded(turn, throwing)).toBeUndefined()
  // Not started yet: the turn went on first.
  expect(failing).not.toHaveBeenCalled()
  await Bun.sleep(1)
  expect(failing.mock.calls[0]?.[0]).toBe(turn.actorUserId)
  expect(throwing).toHaveBeenCalledTimes(1)
  noteUsageRecorded({ teamId: 'team', userId: 'slack:U1' }, failing)
  await Bun.sleep(1)
  expect(failing).toHaveBeenCalledTimes(1)
})

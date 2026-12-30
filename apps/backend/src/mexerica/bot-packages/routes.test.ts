import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { cliTokenDenied } from '@/lib/identity/cli-token-access'

import { freshPackage, packageContents } from './model'
import { createBotPackageRoutes, packageView } from './routes'
import { fakePackageDeps, packageArchive } from './test-support'

describe('bot package routes contract', () => {
  test('the server announces version 1, to the signed-in person only', async () => {
    const app = new Hono<{ Variables: { sessionId: string } }>()

    app.use('*', async (c, next) => {
      if (c.req.header('x-in')) c.set('sessionId', 's')
      await next()
    })
    app.route('/', createBotPackageRoutes(fakePackageDeps()) as never)
    app.onError(errorHandler)
    const path = '/mexerica-bot-packages/capabilities'
    const res = await app.request(path, { headers: { 'x-in': '1' } })

    expect(await res.json()).toMatchObject({ botPackages: { version: 1, routineReview: true } })
    expect((await app.request(path)).status).toBe(403)
  })

  test('the owner sees each connection’s state, and never a skill’s or command’s text', () => {
    const { manifest, files } = packageArchive()
    const installed = freshPackage(packageContents(manifest, files)!)
    const view = packageView(installed, new Set(['gmail']))

    expect(view.requirements.map(({ provider, state }) => [provider, state])).toEqual([
      ['gmail', 'ready'],
      ['notion', 'missing'],
    ])
    expect(packageView(installed, null).requirements[0]?.state).toBe('unknown')
    expect(JSON.stringify(view)).not.toContain('Answer in two sentences.')
    expect(view.memories.every((memory) => !memory.edited)).toBe(true)
  })

  test('an agent cannot update a package, nor read or rewrite its notes', () => {
    for (const [method, path] of [
      ['GET', '/agent/mexerica-bot-packages/bots/b'],
      ['POST', '/agent/mexerica-bot-packages/bots/b/update'],
      ['PUT', '/agent/mexerica-bot-packages/bots/b/memories'],
    ] as const)
      for (const kind of ['agent', 'run'] as const)
        expect(cliTokenDenied({ kind }, method, path)).not.toBeNull()
  })
})

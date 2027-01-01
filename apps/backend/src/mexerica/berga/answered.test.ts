import { expect, test } from 'bun:test'
import { Hono } from 'hono'
import { stream } from 'hono/streaming'

import { agentSessions } from '@/routes/agent-sessions'
import { personalCredentialTokenRoutes } from '@/routes/personal-credential-handouts'

import { composioActionRoutes } from '../composio-action-routes'

import { notesAnswer, onceAnswered } from './answered'

let noted = 0
const call = async () => {
  await Bun.sleep(5)
  onceAnswered(async () => {
    noted++
  })
}

async function serving(app: Hono, run: (url: string) => Promise<void>) {
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: app.fetch })

  noted = 0
  try {
    await run(server.url.href)
  } finally {
    await server.stop(true)
  }
}

test('notes a call once its answer left, whether it worked, failed or had no body', async () => {
  const app = new Hono()

  app.use('*', notesAnswer)
  app.get('/ok', async (c) => {
    await call()

    return c.json({ done: true }, 201, { 'x-kept': 'yes' })
  })
  app.get('/fails', async () => {
    await call()
    throw new Error('the service refused')
  })
  app.get('/empty', async (c) => {
    await call()

    return c.body(null, 204)
  })
  app.onError((_error, c) => c.text('failed', 502))

  await serving(app, async (url) => {
    const ok = await fetch(`${url}ok`)

    expect([ok.status, ok.headers.get('x-kept'), await ok.json()]).toEqual([
      201,
      'yes',
      { done: true },
    ])
    expect(await (await fetch(`${url}fails`)).text()).toBe('failed')
    expect((await fetch(`${url}empty`)).status).toBe(204)
    await Bun.sleep(20)
    expect(noted).toBe(3)
  })
})

test('a call that goes out after the answer began is noted at its end, and not if the caller hung up', async () => {
  let finish = () => {}
  const app = new Hono().get('/', notesAnswer, (c) =>
    stream(c, async (out) => {
      await out.write(' ')
      await call()
      await new Promise<void>((resolve) => {
        finish = resolve
      })
      await out.write('{}')
    }),
  )

  await serving(app, async (url) => {
    const whole = await fetch(url)

    await Bun.sleep(30)
    expect(noted).toBe(0)
    finish()
    expect(await whole.json()).toEqual({})
    await Bun.sleep(20)
    expect(noted).toBe(1)

    const left = new AbortController()

    await fetch(url, { signal: left.signal })
    await Bun.sleep(30)
    left.abort()
    await Bun.sleep(30)
    finish()
    await Bun.sleep(30)
    expect(noted).toBe(1)
  })
})

test('every route a call to the outside comes through notes its answer', () => {
  const paths = (app: { routes: { path: string; handler: unknown }[] }) =>
    app.routes.filter((route) => route.handler === notesAnswer).map((route) => route.path)

  expect(paths(agentSessions)).toContain('/:sessionId/teams/:teamId/mcp-tools')
  expect(paths(personalCredentialTokenRoutes)).toEqual(['/*'])
  expect(paths(composioActionRoutes)).toEqual(['/execute'])
})

import { expect, test } from 'bun:test'
import { Hono } from 'hono'
import { stream } from 'hono/streaming'

import { agentSessions } from '@/routes/agent-sessions'
import { personalCredentialTokenRoutes } from '@/routes/personal-credential-handouts'

import { composioActionRoutes } from '../composio-action-routes'

import { notesAnswer, onceAnswered } from './answered'

let noted = 0
let dropped = 0
const call = async () => {
  await Bun.sleep(5)
  onceAnswered(
    async () => {
      noted++
    },
    async () => {
      dropped++
    },
  )
}

async function serving(app: Hono, run: (url: string) => Promise<void>) {
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: app.fetch })

  noted = 0
  dropped = 0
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
    expect([noted, dropped]).toEqual([3, 0])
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
    expect([noted, dropped]).toEqual([1, 1])
  })
})

test('a call that goes out when its caller is already gone is noted as dropped', async () => {
  const app = new Hono().get('/', notesAnswer, async (c) => {
    await Bun.sleep(60)
    await call()

    return c.json({})
  })

  await serving(app, async (url) => {
    await fetch(url, { signal: AbortSignal.timeout(20) }).catch(() => {})
    await Bun.sleep(100)
    expect([noted, dropped]).toEqual([0, 1])
  })
})

test('a request the server makes to itself is noted with the answer to the Agent', async () => {
  const inner = new Hono().post('/', notesAnswer, async (c) => {
    await call()

    return c.json({})
  })
  let before = -1
  const app = new Hono().post('/', notesAnswer, async (c) => {
    await (await inner.request('/', { method: 'POST' })).json()
    await Bun.sleep(10)
    before = noted

    return c.json({})
  })

  await serving(app, async (url) => {
    await (await fetch(url, { method: 'POST' })).json()
    await Bun.sleep(20)
    expect([before, noted]).toEqual([0, 1])
  })
})

test('every route a call to the outside comes through notes its answer', async () => {
  const paths = (app: { routes: { path: string; handler: unknown }[] }) =>
    app.routes.filter((route) => route.handler === notesAnswer).map((route) => route.path)
  const session = '/:sessionId/teams/:teamId'

  expect(paths(agentSessions)).toEqual(
    expect.arrayContaining([
      `${session}/mcp-tools`,
      `${session}/mcp-servers/:serverId`,
      `${session}/official-mcp/:provider`,
      `${session}/official-mcp/:provider/:connection`,
      `${session}/personal-credentials/*`,
    ]),
  )
  expect(paths(personalCredentialTokenRoutes)).toEqual(['/*'])
  expect(paths(composioActionRoutes)).toEqual(['/execute'])

  // Whoever adds a caller of the check gives its route the note, and a line above.
  const root = new URL('../..', import.meta.url).pathname
  const callers = new Set<string>()

  for (const file of new Bun.Glob('**/*.ts').scanSync(root)) {
    if (/\.(?:test|fixture)\.ts$/u.test(file) || file.startsWith('mexerica/destinations/')) continue
    const text = await Bun.file(root + file).text()

    if (/\b(?:assertDestinations|mcpDestinations|mcpHeldAgain|holdAgain)\(/u.test(text))
      callers.add(file)
  }
  expect(callers).toEqual(
    new Set([
      'lib/claude-code-preview/preview-tools/index.ts',
      'lib/mcp/proxy.ts',
      'mexerica/berga/sent-tools.ts',
      'mexerica/composio-actions.ts',
      'mexerica/direct-connector-write-routes.ts',
      'mexerica/official-mcp/proxy.ts',
      'routes/personal-credential-handouts.ts',
    ]),
  )
})

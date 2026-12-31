import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const calls: { method: string; path: string; body: unknown }[] = []
let controller = new AbortController()
let reply = (_path: string): unknown => ({})

mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({
      epoch: 1,
      api: 'https://example.test',
      token: 'fixture',
      userId: 'person',
      signal: controller.signal,
    }),
  },
})
mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (method: string, path: string, body: unknown) => {
      calls.push({ method, path, body })

      return reply(path)
    },
  },
})

const { completeTodoistUrl, isTodoistUrl, startTodoist } = await import('./todoist.ts')

const callback = 'mexerica://todoist-callback'
const page = 'https://app.todoist.com/oauth/authorize?state=s'

function reset() {
  calls.length = 0
  controller = new AbortController()
  reply = (path) => (path.endsWith('/start') ? { authorizeUrl: page } : {})
}

test('the sign-in this app started finishes once, with its own initiator and purpose', async () => {
  reset()
  assert.equal(isTodoistUrl(`${callback}?state=s&code=c`), true)
  assert.equal(isTodoistUrl('mexerica://google-calendar-callback?state=s'), false)
  assert.equal(await startTodoist('team', 'sync'), page)
  const { initiator } = calls[0]?.body as { initiator: string }

  assert.ok(initiator.length >= 32)
  assert.deepEqual(await completeTodoistUrl(`${callback}?state=s&code=c`), {
    teamId: 'team',
    purpose: 'sync',
  })
  assert.deepEqual(calls[1], {
    method: 'POST',
    path: '/teams/team/todoist/complete',
    body: { state: 's', code: 'c', initiator },
  })
  assert.deepEqual(await completeTodoistUrl(`${callback}?state=s&code=c`), {
    error: 'todoist_not_found',
  })
  assert.equal(calls.length, 2)
})

test('a return this app did not start, or after signing out, sends nothing to the server', async () => {
  reset()
  assert.deepEqual(await completeTodoistUrl(`${callback}?state=s&code=c`), {
    error: 'todoist_not_found',
  })
  await startTodoist('team', 'bots')
  controller.abort()
  await completeTodoistUrl(`${callback}?state=s&code=c`)
  assert.equal(calls.length, 1)
})

test('canceling in Todoist is told as such and ends the sign-in', async () => {
  reset()
  await startTodoist('team', 'bots')
  assert.deepEqual(await completeTodoistUrl(`${callback}?error=access_denied`), {
    teamId: 'team',
    error: 'access_denied',
    sourcePurpose: 'bots',
  })
  assert.equal(calls.length, 1)
})

test('a sign-in page that is not Todoist’s is never opened', async () => {
  reset()
  reply = () => ({ authorizeUrl: 'https://todoist.example.com/oauth/authorize' })
  await assert.rejects(startTodoist('team', 'bots'))
})

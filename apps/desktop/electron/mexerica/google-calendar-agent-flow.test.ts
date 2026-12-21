import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createCalendarAgentFlow, isGoogleCalendarAgentUrl } from './google-calendar-agent-flow.ts'

import type { SignedIn } from '../account-request.ts'

const startTime = Date.parse('2026-12-01T10:00:00Z')
const target = { teamId: 'team', accountId: 'calendar' }
const callback = 'mexerica://google-calendar-agent-callback'
const authorization = 'https://accounts.google.com/o/oauth2/v2/auth?state=fixture-state'

function setup() {
  let now = startTime
  const controller = new AbortController()
  const signed: SignedIn = {
    epoch: 1,
    api: 'https://example.test',
    token: 'fixture-session',
    userId: 'person',
    signal: controller.signal,
  }
  const calls: Parameters<Parameters<typeof createCalendarAgentFlow>[0]['post']>[] = []
  const response = {
    id: target.accountId,
    email: 'persona@example.test',
    status: 'active',
    agentStatus: 'active',
    hiddenCalendarIds: [],
    createdAt: '2026-12-01T09:00:00Z',
  }
  const flow = createCalendarAgentFlow({
    now: () => now,
    signedIn: () => Promise.resolve(signed),
    post: (...args) => {
      calls.push(args)

      return Promise.resolve(
        args[1] === 'start'
          ? { authorizeUrl: authorization, expiresAt: new Date(startTime + 5_000).toISOString() }
          : response,
      )
    },
  })

  return {
    flow,
    calls,
    signed,
    controller,
    response,
    expire: () => {
      now += 5_001
    },
  }
}

test('only the matching callback completes once, on the original account and session', async () => {
  const { flow, calls, signed } = setup()

  assert.equal(isGoogleCalendarAgentUrl(callback), true)
  assert.equal(isGoogleCalendarAgentUrl('mexerica://google-calendar-callback'), false)
  assert.equal(await flow.complete(`${callback}?state=fixture-state&code=code`), null)
  assert.equal(await flow.start(target), authorization)
  assert.equal(await flow.complete(`${callback}?state=other&code=code`), null)
  assert.equal(await flow.complete(`${callback}?state=fixture-state&code=one&code=two`), null)
  assert.equal(calls.length, 1)
  const returned = await flow.complete(`${callback}?state=fixture-state&code=fixture-code`)

  assert.deepEqual(returned, { teamId: target.teamId, authorized: true })
  assert.deepEqual(calls[1], [
    target,
    'complete',
    { state: 'fixture-state', code: 'fixture-code', initiator: calls[0]?.[2].initiator },
    signed,
  ])
  assert.equal(await flow.complete(`${callback}?state=fixture-state&code=fixture-code`), null)
  assert.equal(calls.length, 2)
})

test('expiry, a session change or removing authorization prevents completion', async () => {
  for (const stop of ['expired', 'signed-out', 'revoked']) {
    const { flow, calls, controller, expire } = setup()

    await flow.start(target)
    if (stop === 'expired') expire()
    if (stop === 'signed-out') controller.abort()
    if (stop === 'revoked') flow.forget(target)
    assert.equal(await flow.complete(`${callback}?state=fixture-state&code=fixture-code`), null)
    assert.equal(calls.length, 1)
  }
})

test('an error never completes OAuth, and the server must return the same account active', async () => {
  const { flow, calls, response } = setup()

  await flow.start(target)
  assert.deepEqual(await flow.complete(`${callback}?error=access_denied`), {
    teamId: target.teamId,
    error: 'access_denied',
  })
  assert.equal(calls.length, 1)
  response.id = 'another'
  assert.deepEqual(await flow.complete(`${callback}?state=fixture-state&code=fixture-code`), {
    teamId: target.teamId,
    error: 'complete_failed',
  })
})

// Only the teams of the list have the personal Inbox: outside it nothing is offered, every route
// refuses, and nothing is read or noted for an account connected while the team was on the list.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { completeSignIn, finishCallback, startSignIn } from '../flow'
import { createPersonalInboxRoutes } from '../routes'
import { inboxAccounts, inboxPending } from '../store'

import { recoveryTick } from './recovery'
import { slackThreads } from './store'
import { ana, initiator, slackSuite, teamA, teamB, who } from './slack-suite.fixture'

const testUri = process.env.TEST_MONGODB_URI
const suite = slackSuite(process.env)
const { connect, say, items, inbox, deps } = suite
const saved = process.env.MEXERICA_PERSONAL_INBOX_TEAMS

const pilot = (position: string, ...teams: string[]) => {
  process.env.MEXERICA_PERSONAL_INBOX = position
  process.env.MEXERICA_PERSONAL_INBOX_TEAMS = teams.join(', ')
}

function call(teamId: string, method: string, path = '', body?: object) {
  const host = new Hono<{ Variables: Record<string, unknown> }>()

  host.use('*', async (c, next) => {
    c.set('teamId', teamId)
    c.set('userId', ana)
    c.set('sessionId', 's')
    await next()
  })
  host.route('/personal-inbox', createPersonalInboxRoutes(deps()).team)
  host.onError(errorHandler)

  return host.request(`/personal-inbox${path}`, {
    method,
    ...(body && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  })
}

const offered = async (teamId: string) => {
  const { sources } = (await (await call(teamId, 'GET')).json()) as {
    sources: { source: string; available: boolean }[]
  }

  return sources.find(({ source }) => source === 'slack')!.available
}

const started = async (teamId: string) => {
  const { authorizeUrl } = await startSignIn(
    { teamId, userId: ana, source: 'slack', initiator },
    deps(),
  )

  return new URL(authorizeUrl).searchParams.get('state')!
}

describe.skipIf(!testUri)('teams that have the personal Inbox', () => {
  beforeAll(() => suite.open())
  afterAll(async () => {
    if (saved === undefined) delete process.env.MEXERICA_PERSONAL_INBOX_TEAMS
    else process.env.MEXERICA_PERSONAL_INBOX_TEAMS = saved
    await suite.close()
  })
  beforeEach(async () => {
    await suite.reset()
    pilot('teams', teamA)
  })

  test('only the listed team is offered it, and an empty list is nobody', async () => {
    expect([await offered(teamA), await offered(teamB)]).toEqual([true, false])
    for (const position of ['', 'teams', 'true', 'anything']) {
      pilot(position)
      expect([await offered(teamA), await offered(teamB)]).toEqual([false, false])
    }
    pilot('everyone')
    expect([await offered(teamA), await offered(teamB)]).toEqual([true, true])
    for (const off of ['false', 'off', '0', 'no']) {
      pilot(off, teamA)
      expect(await offered(teamA)).toBe(false)
    }
  })

  test('every route refuses a team outside the list', async () => {
    const key = 'a:C1:1.000000'
    const routes: [string, string, object?][] = [
      ['POST', '/start', { source: 'slack', initiator }],
      ['POST', '/complete', { state: 's', code: 'c', initiator }],
      ['DELETE', '/accounts/a'],
      ['PUT', '/marks', { accountId: 'a', key, version: 1, action: 'read' }],
      ['PUT', '/accounts/a/follow', { key, following: true }],
      ['POST', '/accounts/a/follow-link', { link: 'https://x.slack.com/archives/C1/p1' }],
      ['PUT', '/accounts/a/gap', { until: new Date().toISOString() }],
      ['POST', '/accounts/a/replies', { operationId: 'o'.repeat(16), key, text: 'oi' }],
      ['POST', '/replies/o/check'],
      ['POST', '/replies/o/resolve', { sent: true }],
      ['GET', `/accounts/a/context?key=${key}`],
    ]
    const registered = createPersonalInboxRoutes().team.routes.filter(
      ({ method, path }) => method !== 'ALL' && path !== '/',
    )

    // A route added later has to be tried here too.
    expect(routes).toHaveLength(new Set(registered.map((r) => `${r.method} ${r.path}`)).size)
    for (const [method, path, body] of routes) {
      const response = await call(teamB, method, path, body)

      expect([path, response.status]).toEqual([path, 404])
      expect(await response.json()).toMatchObject({
        error: { code: 'personal_inbox_unavailable' },
      })
    }
    expect((await call(teamA, 'POST', '/start', { source: 'slack', initiator })).status).toBe(200)
  })

  test('a sign-in under way ends when the team leaves the list, and its token is revoked', async () => {
    const early = await started(teamA)

    pilot('teams')
    expect(await finishCallback({ state: early, code: 'T1:UANA' }, deps())).toEqual({
      error: 'personal_inbox_unavailable',
    })
    expect(suite.slack.count('oauth.v2.access')).toBe(0)

    pilot('teams', teamA)
    const back = await finishCallback({ state: await started(teamA), code: 'T1:UANA' }, deps())

    if ('error' in back) throw new Error(back.error)
    pilot('teams')
    await expect(
      completeSignIn({ teamId: teamA, userId: ana, initiator, ...back }, deps()),
    ).rejects.toMatchObject({ code: 'personal_inbox_unavailable' })
    expect(suite.slack.count('auth.revoke')).toBe(1)
    expect(await inboxAccounts().countDocuments()).toBe(0)
    expect(await inboxPending().countDocuments()).toBe(0)
  })

  test('off the list nothing is read or noted; back on it the account is still there', async () => {
    pilot('everyone')
    await connect(who(ana), 'T1:UANA')
    await connect(who(ana, teamB), 'T1:UANA')
    await recoveryTick(deps())
    await say('<@UANA> first')
    expect([(await items(who(ana))).length, (await items(who(ana, teamB))).length]).toEqual([1, 1])

    pilot('teams', teamA)
    await say('<@UANA> second')
    expect(await slackThreads().countDocuments({ teamId: teamA })).toBe(2)
    expect(await slackThreads().countDocuments({ teamId: teamB })).toBe(1)
    expect(await inbox(who(ana, teamB))).toMatchObject({ accounts: [], items: [] })

    // With no team left, a day of turns asks Slack nothing.
    pilot('teams')
    const before = suite.slack.calls.length

    for (let hour = 0; hour < 24; hour++) {
      suite.clock += 60 * 60_000
      await recoveryTick(deps())
    }
    expect(suite.slack.calls).toHaveLength(before)

    pilot('everyone')
    await recoveryTick(deps())
    const [account] = (await inbox(who(ana, teamB))).accounts

    expect(account).toMatchObject({ status: 'active' })
    // What was missed meanwhile is told, not hidden.
    expect(account).toHaveProperty('gap')
  })
})

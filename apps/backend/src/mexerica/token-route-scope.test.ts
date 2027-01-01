import { describe, expect, test } from 'bun:test'

import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { authenticateFromCookies } from '@/lib/cookie-auth'
import { errorHandler } from '@/lib/errors'
import { signNuphosToken } from '@/lib/identity/auth'
import { cliTokenDenied } from '@/lib/identity/cli-token-access'
import { createBergaRoutes } from '@/mexerica/berga/routes'
import { createMethodRoutes } from '@/mexerica/memory-methods/routes'
import { createProjectRoutes } from '@/mexerica/projects/routes'
import { createUserSession } from '@/lib/identity/sessions'
import { useDb } from '@/lib/test/doubles/db'

import type { TeamAuthVariables } from '@/middleware/auth'

const USER = new ObjectId()
const sessions: Record<string, unknown>[] = []

useDb({
  db: () => ({
    collection: (name: string) => ({
      insertOne: async (doc: Record<string, unknown>) => {
        sessions.push(doc)
      },
      updateOne: async () => ({ modifiedCount: 1 }),
      findOne: async (filter: Record<string, unknown>) =>
        name === 'users'
          ? { _id: USER, email: 'person@example.com', username: 'person', createdAt: new Date() }
          : (sessions.find((doc) => doc.secretHash === filter.secretHash) ?? null),
    }),
  }),
})

const run = { kind: 'run' as const }
const agent = { kind: 'agent' as const }
const personal = { kind: 'personal' as const }

describe('a bot or task never gives its person’s say-so', () => {
  test('team image changes follow the same token rules as renaming the team', () => {
    for (const method of ['PUT', 'DELETE']) {
      for (const path of ['/teams/t1/avatar', '/teams/t1/avatar/']) {
        expect(cliTokenDenied(run, method, path)).not.toBeNull()
        expect(cliTokenDenied(agent, method, path)).not.toBeNull()
        expect(cliTokenDenied({ ...agent, botSessionId: 'bot' }, method, path)).not.toBeNull()
        expect(cliTokenDenied(personal, method, path)).toBeNull()
      }
    }
    expect(cliTokenDenied(agent, 'GET', '/teams/t1/avatar')).toBeNull()
  })

  test('waiting messages and held drafts are changed by the person or a personal token only', () => {
    const queue = '/agent/conversations/c1/queue'

    for (const [method, path] of [
      ['DELETE', `${queue}/m1`],
      ['PUT', `${queue}/order`],
      ['POST', `${queue}/m1/computer-wait`],
      ['POST', '/agent/conversations/c1/mexerica-queue/order'],
      ['GET', '/agent/conversations/c1/computer-waits/w1/draft'],
      ['DELETE', '/agent/conversations/c1/computer-waits/w1/draft'],
    ] as const) {
      expect(cliTokenDenied(run, method, path)).not.toBeNull()
      expect(cliTokenDenied(agent, method, path)).not.toBeNull()
      expect(cliTokenDenied(personal, method, path)).toBeNull()
    }
    expect(cliTokenDenied(run, 'GET', queue)).toBeNull()
    expect(cliTokenDenied(agent, 'POST', '/agent/conversations/c1/computer-waits')).toBeNull()
  })

  test('question cards are answered and resolved by the person or a personal token only', () => {
    for (const path of [
      '/agent/conversations/c1/decisions/q1/answer',
      '/agent/conversations/c1/decisions/q1/resolve',
      '/agent/conversations/c1/decisions/q1/answer/',
    ]) {
      expect(cliTokenDenied(run, 'POST', path)).not.toBeNull()
      expect(cliTokenDenied(agent, 'POST', path)).not.toBeNull()
      expect(cliTokenDenied(personal, 'POST', path)).toBeNull()
    }
  })

  test('only the person switches a linked PR review watch', () => {
    const watch = '/agent/conversations/c1/resources/r1/watch'

    expect(cliTokenDenied(run, 'PATCH', watch)).not.toBeNull()
    expect(cliTokenDenied(agent, 'PATCH', watch)).not.toBeNull()
    expect(cliTokenDenied(personal, 'PATCH', watch)).toBeNull()
  })

  test('a task does not react through the reactions route', () => {
    const reaction = '/agent/conversations/c1/messages/m1/reactions/x'

    for (const method of ['PUT', 'DELETE'])
      expect(cliTokenDenied(run, method, reaction)).not.toBeNull()
  })

  test('the OAuth consent page takes a sign-in session cookie, not a run token', async () => {
    const as = (token: string) => authenticateFromCookies(`nuphos_token=${token}`)

    expect(await as(signNuphosToken(USER, 60))).toBeNull()
    expect((await as(await createUserSession(USER.toHexString())))?.user.id).toBe(
      USER.toHexString(),
    )
  })
})

describe('Mexerica routes for people refuse bots and tasks', () => {
  const appFor = (auth: Partial<TeamAuthVariables>) => {
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('sessionId', 'human')
      c.set('userId', 'user-1')
      c.set('teamId', 'team-1')
      for (const [k, v] of Object.entries(auth)) c.set(k as keyof TeamAuthVariables, v)
      await next()
    })
    app.route('/berga', createBergaRoutes())
    app.route('/projects', createProjectRoutes())
    app.route('/', createMethodRoutes())

    return app
  }
  const post = (body: unknown) => ({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

  for (const [name, auth] of [
    ['task', { agentRun: true as const }],
    ['bot', { cliToken: { kind: 'agent' } as TeamAuthVariables['cliToken'] }],
  ] as const) {
    test(`a ${name} cannot consent to BERGA autonomy or answer its proposals`, async () => {
      const app = appFor(auth)

      expect((await app.request('/berga/autonomy/a1/answer', post({ accept: true }))).status).toBe(
        403,
      )
      expect((await app.request('/berga/proposals/p1/answer', post({ accept: true }))).status).toBe(
        403,
      )
    })

    test(`a ${name} cannot manage projects or memory methods`, async () => {
      const app = appFor(auth)

      expect((await app.request('/projects', post({ name: 'P' }))).status).toBe(403)
      expect((await app.request('/memory-methods?teamId=team-1', post({}))).status).toBe(403)
    })
  }
})

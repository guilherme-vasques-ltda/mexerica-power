import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { createBlindPickRoutes } from './routes'

import type { BlindPickDoc } from './blind-pick'
import type { TeamAuthVariables } from '@/middleware/auth'

type TaskRow = {
  sessionId: string
  teamId: string
  title: string
  kind?: 'channel'
  external?: 'slack' | 'telegram'
  avatar?: string
  archivedAt?: Date
  readers: string[]
}

function harness(auth: Partial<TeamAuthVariables> = {}, flip: 0 | 1 = 1) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const store = new Map<string, BlindPickDoc>()
  const tasks: TaskRow[] = [
    { sessionId: 'root', teamId: 'team', title: 'Main Proposal', readers: ['owner', 'other'] },
    { sessionId: 'cand-1', teamId: 'team', title: 'Attempt Alpha', readers: ['owner'] },
    { sessionId: 'cand-2', teamId: 'team', title: 'Attempt Beta', readers: ['owner'] },
    {
      sessionId: 'archived',
      teamId: 'team',
      title: 'Old',
      archivedAt: new Date(),
      readers: ['owner'],
    },
    { sessionId: 'other-team', teamId: 'team-2', title: 'Foreign', readers: ['owner'] },
  ]

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('sessionId', 'human')
    c.set('teamId', 'team')
    c.set('teamRole', 'EDITOR')
    c.set('userId', c.req.header('viewer') ?? 'owner')
    for (const [k, v] of Object.entries(auth)) c.set(k as keyof TeamAuthVariables, v)
    await next()
  })

  app.route(
    '/',
    createBlindPickRoutes({
      readConversation: (sessionId, userId, teamId) => {
        const found = tasks.find(
          (row) =>
            row.sessionId === sessionId && row.teamId === teamId && row.readers.includes(userId),
        )

        return Promise.resolve(found ?? null)
      },
      insert: (doc) => {
        store.set(doc._id, structuredClone(doc))

        return Promise.resolve()
      },
      findById: (actor, id) => {
        const doc = store.get(id)

        if (doc?.teamId !== actor.teamId || doc.userId !== actor.userId)
          return Promise.resolve(null)

        return Promise.resolve(structuredClone(doc))
      },
      list: (actor, sourceSessionId, limit = 20) =>
        Promise.resolve(
          [...store.values()]
            .filter(
              (doc) =>
                doc.teamId === actor.teamId &&
                doc.userId === actor.userId &&
                (!sourceSessionId || doc.sourceSessionId === sourceSessionId),
            )
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
            .slice(0, limit)
            .map((doc) => structuredClone(doc)),
        ),
      commit: (actor, next) => {
        const existing = store.get(next._id)

        if (
          existing?.teamId !== actor.teamId ||
          existing.userId !== actor.userId ||
          existing.status !== 'open'
        )
          return Promise.resolve(false)
        store.set(next._id, structuredClone(next))

        return Promise.resolve(true)
      },
      now: () => new Date('2026-12-19T12:00:00.000Z'),
      flip: () => flip,
    }),
  )

  const post = (path: string, body: object, viewer = 'owner') =>
    app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', viewer },
      body: JSON.stringify(body),
    })

  const get = (path: string, viewer = 'owner') => app.request(path, { headers: { viewer } })

  return { app, store, post, get }
}

const validCreate = {
  sourceSessionId: 'root',
  promptSummary: 'Compare contract drafts',
  candidates: [
    { sessionId: 'cand-1', text: 'First draft text' },
    { sessionId: 'cand-2', text: 'Second draft text' },
  ],
}

const validChecks = {
  complete: true,
  format: true,
  grounded: true,
  numbers: true,
  ready: true,
  clean: true,
}

test('rejects non-interactive, agent, CLI, and preview callers with 403', async () => {
  for (const auth of [
    { agentRun: true as const },
    { sessionId: undefined },
    { previewConversationOwnerUserId: 'owner' },
    { cliToken: { id: 'tok', kind: 'personal' as const, name: 'cli' } },
  ]) {
    const { get, post } = harness(auth)

    expect((await get('/')).status).toBe(403)
    expect((await post('/', validCreate)).status).toBe(403)
  }
})

test('rejects unreadable, archived, cross-team, and identical candidates', async () => {
  const { post } = harness()

  expect(
    (
      await post('/', {
        ...validCreate,
        candidates: [
          { sessionId: 'cand-1', text: 'A' },
          { sessionId: 'cand-1', text: 'B' },
        ],
      })
    ).status,
  ).toBe(400)

  expect(
    (
      await post('/', {
        ...validCreate,
        candidates: [
          { sessionId: 'cand-1', text: 'A' },
          { sessionId: 'archived', text: 'B' },
        ],
      })
    ).status,
  ).toBe(404)

  expect(
    (
      await post('/', {
        ...validCreate,
        candidates: [
          { sessionId: 'cand-1', text: 'A' },
          { sessionId: 'other-team', text: 'B' },
        ],
      })
    ).status,
  ).toBe(404)

  expect((await post('/', validCreate, 'other')).status).toBe(404)
})

test('masks origin on create/get, enforces owner-only reads, reveals on pick, and returns 409 on second pick', async () => {
  const { post, get } = harness({}, 1)

  const createdRes = await post('/', validCreate)

  expect(createdRes.status).toBe(201)
  expect(createdRes.headers.get('cache-control')).toBe('private, no-store')
  const created = (await createdRes.json()) as {
    id: string
    status: string
    options: { optionId: string; text: string }[]
  }
  const rawCreated = JSON.stringify(created)

  expect(created.status).toBe('open')
  expect(rawCreated).not.toContain('cand-1')
  expect(rawCreated).not.toContain('cand-2')
  expect(rawCreated).not.toContain('Attempt Alpha')
  expect(rawCreated).not.toContain('Attempt Beta')

  // Owner-only isolation: another team member cannot read or pick.
  expect((await get(`/${created.id}`, 'other')).status).toBe(404)
  const otherList = (await (await get('/?sourceSessionId=root', 'other')).json()) as {
    items: unknown[]
  }

  expect(otherList.items).toEqual([])
  expect(
    (await post(`/${created.id}/pick`, { choice: 'A', checks: validChecks }, 'other')).status,
  ).toBe(404)

  // Missing checklist criterion rejected with 400.
  expect(
    (
      await post(`/${created.id}/pick`, {
        choice: 'A',
        checks: { complete: true, format: true, grounded: true, numbers: true, ready: true },
      })
    ).status,
  ).toBe(400)

  // Pick reveals server-derived labels and winnerSessionId (flip = 1 -> A is cand-2).
  const pickedRes = await post(`/${created.id}/pick`, {
    choice: 'A',
    checks: validChecks,
    note: 'Cleaner numbers',
  })

  expect(pickedRes.status).toBe(200)
  const picked = (await pickedRes.json()) as {
    status: string
    winnerSessionId: string
    options: [
      { optionId: string; sessionId: string; label: string },
      { optionId: string; sessionId: string; label: string },
    ]
  }

  expect(picked.status).toBe('picked')
  expect(picked.winnerSessionId).toBe('cand-2')
  expect(picked.options[0].label).toBe('Attempt Beta')
  expect(picked.options[1].label).toBe('Attempt Alpha')

  // Second pick conflicts with 409.
  expect((await post(`/${created.id}/pick`, { choice: 'B', checks: validChecks })).status).toBe(409)
})

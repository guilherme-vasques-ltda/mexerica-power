import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { BLIND_PICK_MAX_CANDIDATE_TEXT } from './blind-pick'
import { createBlindPickRoutes, extractAssistantPartsText } from './routes'

import type { BlindPickDoc } from './blind-pick'
import type { TeamAuthVariables } from '@/middleware/auth'

type TaskRow = {
  sessionId: string
  userId: string
  teamId: string
  title: string
  kind?: 'channel'
  external?: 'slack' | 'telegram'
  avatar?: string
  archivedAt?: Date
  readers: string[]
  latestOutput?: string | null
}

function harness(auth: Partial<TeamAuthVariables> = {}, flip: 0 | 1 = 1) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const store = new Map<string, BlindPickDoc>()
  const makeTask = (
    sessionId: string,
    title: string,
    latestOutput: string | null,
    extra: Partial<TaskRow> = {},
  ): TaskRow => ({
    sessionId,
    userId: 'owner',
    teamId: 'team',
    title,
    readers: ['owner'],
    latestOutput,
    ...extra,
  })
  const tasks: TaskRow[] = [
    makeTask('root', 'Main Proposal', 'Root output text', { readers: ['owner', 'other'] }),
    makeTask('cand-1', 'Attempt Alpha', 'Server-loaded first draft text'),
    makeTask('cand-2', 'Attempt Beta', 'Server-loaded second draft text', { userId: 'teammate' }),
    makeTask('empty-task', 'Secret Empty Model', null),
    makeTask('long-task', 'Long Model', 'x'.repeat(BLIND_PICK_MAX_CANDIDATE_TEXT + 500)),
    makeTask('archived', 'Old', 'Archived text', { archivedAt: new Date() }),
    makeTask('external-task', 'Slack Task', 'Slack text', { external: 'slack' }),
    makeTask('other-team', 'Foreign', 'Foreign text', { teamId: 'team-2' }),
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
      loadLatestOutput: (sessionId, teamId, ownerUserId) => {
        const found = tasks.find(
          (row) =>
            row.sessionId === sessionId && row.teamId === teamId && row.userId === ownerUserId,
        )

        return Promise.resolve(found?.latestOutput ?? null)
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
  candidates: ['cand-1', 'cand-2'],
}

const validChecks = {
  complete: true,
  format: true,
  grounded: true,
  numbers: true,
  ready: true,
  clean: true,
}

test('extractAssistantPartsText joins non-empty text parts and ignores tool parts', () => {
  expect(
    extractAssistantPartsText([
      { type: 'tool-call', toolName: 'search' },
      { type: 'text', text: 'First paragraph' },
      { type: 'text', text: '   ' },
      { type: 'text', text: 'Second paragraph' },
    ]),
  ).toBe('First paragraph\nSecond paragraph')
})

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

test('rejects client-supplied candidate objects, identical, unreadable, archived, external, cross-team, and empty-output candidates', async () => {
  const { post } = harness()

  // Client can no longer supply candidate text directly.
  expect(
    (
      await post('/', {
        sourceSessionId: 'root',
        candidates: [
          { sessionId: 'cand-1', text: 'Forged A' },
          { sessionId: 'cand-2', text: 'Forged B' },
        ],
      })
    ).status,
  ).toBe(400)

  expect((await post('/', { ...validCreate, candidates: ['cand-1', 'cand-1'] })).status).toBe(400)
  expect((await post('/', { ...validCreate, candidates: ['cand-1', 'archived'] })).status).toBe(404)
  expect(
    (await post('/', { ...validCreate, candidates: ['cand-1', 'external-task'] })).status,
  ).toBe(404)
  expect((await post('/', { ...validCreate, candidates: ['cand-1', 'other-team'] })).status).toBe(
    404,
  )
  expect((await post('/', validCreate, 'other')).status).toBe(404)

  const missingRes = await post('/', { ...validCreate, candidates: ['cand-1', 'empty-task'] })

  expect(missingRes.status).toBe(400)
  const missingBody = await missingRes.text()

  expect(missingBody).toContain('missing_candidate_output')
  expect(missingBody).not.toContain('Secret Empty Model')
  expect(missingBody).not.toContain('empty-task')
})

test('loads real outputs server-side, bounds long outputs, masks origin while open, reveals on pick, and conflicts on second pick', async () => {
  const { post, get } = harness({}, 1)

  const longRes = await post('/', { ...validCreate, candidates: ['cand-1', 'long-task'] })

  expect(longRes.status).toBe(201)
  const longView = (await longRes.json()) as { options: [{ text: string }, { text: string }] }

  expect(longView.options[0].text).toHaveLength(BLIND_PICK_MAX_CANDIDATE_TEXT)

  const createdRes = await post('/', validCreate)

  expect(createdRes.status).toBe(201)
  expect(createdRes.headers.get('cache-control')).toBe('private, no-store')
  const created = (await createdRes.json()) as {
    id: string
    status: string
    options: [{ optionId: string; text: string }, { optionId: string; text: string }]
  }
  const rawCreated = JSON.stringify(created)

  expect(created.status).toBe('open')
  expect(created.options[0].text).toBe('Server-loaded second draft text')
  expect(created.options[1].text).toBe('Server-loaded first draft text')
  expect(rawCreated).not.toContain('cand-1')
  expect(rawCreated).not.toContain('cand-2')
  expect(rawCreated).not.toContain('Attempt Alpha')
  expect(rawCreated).not.toContain('Attempt Beta')

  expect((await get(`/${created.id}`, 'other')).status).toBe(404)
  const otherList = (await (await get('/?sourceSessionId=root', 'other')).json()) as {
    items: unknown[]
  }

  expect(otherList.items).toEqual([])
  expect(
    (await post(`/${created.id}/pick`, { choice: 'A', checks: validChecks }, 'other')).status,
  ).toBe(404)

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

  expect((await post(`/${created.id}/pick`, { choice: 'B', checks: validChecks })).status).toBe(409)
})

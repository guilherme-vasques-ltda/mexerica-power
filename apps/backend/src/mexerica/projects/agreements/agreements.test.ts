import { randomUUID } from 'node:crypto'

import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'

import { canEditProject, canSeeProject } from '../access'
import { createDeliverableRoutes } from '../deliverables/routes'

import { deadline } from './deadline'
import { deliveryCheckRoutes } from './routes'

import type { DeliverableDoc } from '../deliverables/schema'
import type { DeliverableStore } from '../deliverables/store'
import type { ProjectDoc } from '../schema'
import type { ProjectActor } from '../service'
import type { ProjectStore } from '../store'
import type { Decision, DecisionStore } from './service'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const projectId = randomUUID()
const noteId = randomUUID()
const first = randomUUID()
const second = randomUUID()
const expected = '2027-02-05T18:00:00-03:00'
const same = '2027-02-06T00:00:00+03:00'
const different = '2027-02-05T20:00:00-03:00'
const declaration = (value: string) => `Deadline: ${value}`
const savedDecision = (instant: string): Decision['decision'] => ({
  subject: 'Sale',
  conditions: [
    {
      key: 'deadline',
      label: 'Prazo',
      kind: 'deadline',
      value: { kind: 'instant', instant, timeZone: 'America/Sao_Paulo' },
    },
  ],
})
const approved = declaration(expected)
const ok = declaration(same)
const wrong = declaration(different)
const now = new Date('2027-02-04T00:00:00Z')
const path = `/${projectId}/decisions/${noteId}/delivery-check`

describe('deadline evidence', () => {
  test('matches the same instant across a date boundary and locates the line in the document', () => {
    expect(deadline(approved)?.instant).toBe(deadline(ok)?.instant)
    expect(deadline('Deadline: 2027-02-05T21:00:00.125Z')?.instant).toBe(
      deadline('Deadline: 2027-02-06T00:00:00.125+03:00')?.instant,
    )
    expect(deadline(`Friday publication date\r\n\r\n${approved}\r\n\r\nDraft`)).toMatchObject({
      value: expected,
      line: 3,
    })
  })

  test.each([
    'Friday at 18:00',
    'Deadline: 18:00',
    'Deadline: 2027-02-05T18:00',
    'Deadline: 2027-02-29T18:00Z',
    'Deadline: 2027-02-05T24:00Z',
    'Deadline: 2027-02-05T18:00-00:00',
    'Deadline: 2027-02-05T18:00+14:01',
    'Deadline: 2027-02-05T18:00-15:00',
    'Deadline: 2027-02-05T18:00+01:60',
    'Deadline: 2027-02-05T18:00:00.1234Z',
    `> ${approved}`,
    '```text\n' + approved + '\n```',
    `<!--\n${approved}\n-->`,
    `A reference\n${approved}`,
    `${approved}\n\n${wrong}`,
    `${approved}\n\nEnd of sale\n${wrong}`,
    `${approved}\n\nEnd of sale\n  Deadline:\tFriday`,
    `${approved}\n\nDeadline: Friday`,
    `${approved} or 20:00`,
  ])('fails closed for ambiguous or invalid evidence (%s)', (text) => {
    expect(deadline(text)).toBeUndefined()
  })
})

function harness(enabled = true) {
  const teamId = 'team'
  const userId = 'owner'
  const who: ProjectActor = { userId, teamId, role: 'EDITOR' }
  const project: ProjectDoc = {
    _id: projectId,
    teamId,
    createdBy: userId,
    name: 'Example',
    folder: 'example',
    repos: [],
    instructions: '',
    memberIds: ['editor', 'reader'],
    visibility: 'members',
    revision: 1,
    createdAt: now,
    updatedAt: now,
  }
  const row: Decision = { decision: savedDecision(expected), version: 1 }
  const deliveries = new Map<string, DeliverableDoc>(
    [first, second].map((id) => [
      id,
      {
        _id: id,
        teamId,
        projectId,
        folder: '',
        kind: 'file',
        status: 'todo',
        title: id === first ? 'Draft page' : 'Draft email',
        content: approved,
        link: null,
        source: { by: 'bot', userId, botId: id, sessionId: id },
        revision: 1,
        createdAt: now,
        updatedAt: now,
      },
    ]),
  )
  const store = {
    get: async (team: string, project: string, id: string) => {
      const row = deliveries.get(id)

      return row?.teamId === team && row.projectId === project ? structuredClone(row) : null
    },
  } as DeliverableStore
  const projects = {
    get: async (team: string, id: string) =>
      team === teamId && id === projectId ? structuredClone(project) : null,
  } as ProjectStore
  const decisions: DecisionStore = {
    access: async (actor, id) => {
      if (id !== projectId || actor.teamId !== teamId || !canSeeProject(project, actor.userId))
        throw new AppError(404, 'not_found', 'Decision unavailable')

      return {
        project: structuredClone(project),
        canEdit: canEditProject(project, actor.userId, actor.role),
      }
    },
    read: async (_team, _project, id) => (id === noteId ? structuredClone(row) : null),
    save: async (_team, _project, _id, version, expectedId, check) => {
      if (row.version !== version || (row.deadlineCheck?.id ?? null) !== expectedId) return false
      if (check) row.deadlineCheck = check
      else delete row.deadlineCheck

      return true
    },
  }
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (ctx, next) => {
    ctx.set('teamId', who.teamId)
    ctx.set('userId', who.userId)
    ctx.set('teamRole', who.role)
    await next()
  })
  app.route(
    '/',
    deliveryCheckRoutes(
      { projects, store, now: () => now },
      () => enabled,
      decisions,
      async () => [{ projectId, noteId }],
    ),
  )

  return {
    row,
    who,
    project,
    deliveries,
    store,
    read: () => app.request(path),
    alerts: () => app.request('/deadline-alerts'),
    save: (patch: Record<string, unknown> = {}) =>
      app.request(path, {
        method: 'PATCH',
        body: JSON.stringify({
          expectedId: null,
          decisionVersion: 1,
          deliverables: [
            { id: first, revision: 1 },
            { id: second, revision: 1 },
          ],
          ...patch,
        }),
        headers: { 'content-type': 'application/json' },
      }),
  }
}

describe('read-only pilot on the decisions and drafts', () => {
  test('the Tower shows divergence once to an owner and removes it after correction or access loss', async () => {
    const f = harness()

    expect((await f.save()).status).toBe(204)
    expect(await (await f.alerts()).json()).toEqual({ items: [] })
    Object.assign(f.deliveries.get(first)!, { content: wrong, revision: 2 })
    expect(await (await f.alerts()).json()).toMatchObject({
      items: [
        {
          projectId,
          noteId,
          projectName: 'Example',
          expected,
          status: 'divergent',
          items: [
            { id: first, revision: 2, value: different, status: 'divergent' },
            { id: second, status: 'verified' },
          ],
        },
      ],
    })
    Object.assign(f.deliveries.get(first)!, { content: approved, revision: 3 })
    expect(await (await f.alerts()).json()).toEqual({ items: [] })
    Object.assign(f.deliveries.get(first)!, { content: wrong, revision: 4 })
    f.who.userId = 'editor'
    expect(await (await f.alerts()).json()).toEqual({ items: [] })
    f.who.userId = 'owner'
    f.project.createdBy = 'someone-else'
    expect(await (await f.alerts()).json()).toEqual({ items: [] })
    expect((await harness(false).alerts()).status).toBe(404)
  })

  test('two drafts from distinct agents are checked independently with exact revisions', async () => {
    const f = harness()

    expect((await f.save()).status).toBe(204)
    f.deliveries.get(first)!.content = ok
    expect(await (await f.read()).json()).toMatchObject({
      expected,
      status: 'verified',
      items: [{ revision: 1, value: same, status: 'verified', line: 1 }, { status: 'verified' }],
    })
    Object.assign(f.deliveries.get(first)!, { content: wrong, revision: 2 })
    Object.assign(f.deliveries.get(second)!, { content: wrong, revision: 2 })
    expect(await (await f.read()).json()).toMatchObject({
      status: 'divergent',
      items: [
        { revision: 2, status: 'divergent' },
        { revision: 2, status: 'divergent' },
      ],
    })
    f.deliveries.get(second)!.content = 'Draft without independent evidence'
    const restored = { ...f.deliveries.get(first)!, content: approved, revision: 3 }

    f.deliveries.set(first, restored)
    expect(await (await f.read()).json()).toMatchObject({
      status: 'unverified',
      items: [{ revision: 3, status: 'verified' }, { status: 'unverified' }],
    })
    f.deliveries.delete(second)
    expect(await (await f.read()).json()).toMatchObject({
      status: 'unverified',
      items: [{ revision: 3 }, null],
    })
    expect(f.deliveries.get(first)).toEqual(restored)
  })

  test('decision changes invalidate checks, writes reject stale settings, and disabling keeps drafts', async () => {
    const f = harness()

    expect((await f.save()).status).toBe(204)
    expect((await f.save()).status).toBe(409)
    Object.assign(f.row, { version: 2, decision: savedDecision(different) })
    const expectedId = f.row.deadlineCheck?.id

    expect(await (await f.read()).json()).toEqual({
      canManage: true,
      version: 2,
      checkId: expectedId,
      status: 'changed',
    })
    expect((await f.save({ expectedId })).status).toBe(409)
    expect((await f.save({ expectedId, decisionVersion: 2 })).status).toBe(204)
    expect(await (await f.read()).json()).toMatchObject({ expected: different })
    expect(
      (
        await f.save({
          expectedId: f.row.deadlineCheck?.id,
          decisionVersion: 2,
          deliverables: null,
        })
      ).status,
    ).toBe(204)
    expect(await (await f.read()).json()).toMatchObject({ status: 'off' })
    expect(f.row.decision).toEqual(savedDecision(different))
    expect(f.deliveries.size).toBe(2)
  })

  test('an unpublished or date-only deadline cannot become a comparison', async () => {
    const f = harness()

    delete f.row.decision
    expect((await f.save()).status).toBe(400)
    f.row.decision = {
      subject: 'Sale',
      conditions: [
        {
          key: 'deadline',
          label: 'Prazo',
          kind: 'deadline',
          value: { kind: 'date', date: '2027-02-05' },
        },
      ],
    }
    expect((await f.save()).status).toBe(400)
    expect(await (await f.read()).json()).toMatchObject({ status: 'off' })
  })

  test('only the owner opts in, readers get the result, and outsiders get no clues', async () => {
    const f = harness()

    Object.assign(f.who, { userId: 'editor' })
    expect((await f.save()).status).toBe(403)
    Object.assign(f.who, { userId: 'owner' })
    expect((await f.save()).status).toBe(204)
    Object.assign(f.who, { userId: 'reader', role: 'VIEWER' })
    expect(await (await f.read()).json()).toMatchObject({ status: 'verified', canManage: false })
    expect((await f.save()).status).toBe(403)
    f.project.visibility = 'private'
    f.project.revision += 1
    const revoked = await f.read()

    expect(revoked.status).toBe(404)
    expect(await revoked.text()).not.toContain('Draft')
    Object.assign(f.who, { role: 'ADMINISTRATOR', userId: 'outsider' })
    expect((await f.read()).status).toBe(404)
    Object.assign(f.who, { teamId: 'other', userId: 'owner' })
    expect((await f.read()).status).toBe(404)
  })

  test('rejects another project, links, repeated documents and stale snapshots', async () => {
    const f = harness()

    f.deliveries.get(first)!.projectId = randomUUID()
    expect((await f.save()).status).toBe(404)
    Object.assign(f.deliveries.get(first)!, { projectId, link: 'https://example.test' })
    expect((await f.save()).status).toBe(404)
    Object.assign(f.deliveries.get(first)!, { link: null, revision: 2 })
    expect((await f.save()).status).toBe(409)
    expect(
      (
        await f.save({
          deliverables: [
            { id: first, revision: 2 },
            { id: first, revision: 2 },
          ],
        })
      ).status,
    ).toBe(400)
    expect((await harness(false).read()).status).toBe(404)
  })

  test('revision changes and revoked membership during a read fail closed', async () => {
    const f = harness()

    expect((await f.save()).status).toBe(204)
    const get = f.store.get.bind(f.store)
    let reads = 0

    f.store.get = async (...args) => {
      const doc = await get(...args)

      if (++reads === 2) f.deliveries.get(first)!.revision = 2

      return doc
    }
    expect((await f.read()).status).toBe(409)
    Object.assign(f.who, { userId: 'reader', role: 'VIEWER' })
    f.store.get = async (...args) => {
      f.project.memberIds = []

      return get(...args)
    }
    expect((await f.read()).status).toBe(404)
  })

  test('the actual deliverables router refuses agent runs before checking', async () => {
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (ctx, next) => {
      ctx.set('agentRun', true)
      await next()
    })
    app.route('/', createDeliverableRoutes({ enabled: () => true }))
    expect((await app.request(path)).status).toBe(403)
  })
})

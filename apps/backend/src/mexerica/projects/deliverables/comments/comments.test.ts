import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { MEXERICA_TEAM_DATA } from '@/mexerica/team-data/registry'

import { createDeliverableRoutes } from '../routes'

import { COMMENT_LIMITS, COMMENT_PAGE, createCommentSchema } from './schema'
import { listComments } from './service'

import type { ProjectStore } from '../../store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { DeliverableCommentDoc } from './schema'
import type { CommentDeps } from './service'

const untouched: ProjectStore = {
  list: () => Promise.reject(new Error('unused')),
  get: () => Promise.reject(new Error('unused')),
  insert: () => Promise.reject(new Error('unused')),
  update: () => Promise.reject(new Error('unused')),
  remove: () => Promise.reject(new Error('unused')),
}

function gate(comments: boolean, who: { agentRun?: boolean; cli?: 'agent' } = {}) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', 'team-1')
    c.set('userId', 'ana')
    c.set('teamRole', 'EDITOR')
    if (who.agentRun) c.set('agentRun', true)
    if (who.cli) c.set('cliToken', { id: 't1', kind: who.cli, name: 'cli' })
    await next()
  })
  app.route(
    '/',
    createDeliverableRoutes({ projects: untouched, enabled: () => true, comments: () => comments }),
  )

  return app
}

const id = '00000000-0000-4000-8000-000000000000'
const path = `/${id}/${id}/comments`

describe('comment routes', () => {
  test('switched off, they answer 404 before reading anything', async () => {
    expect((await gate(false).request(path)).status).toBe(404)
    expect((await gate(false).request(`${path}/${id}`, { method: 'PATCH' })).status).toBe(404)
    expect((await gate(false).request(`${path}/${id}/replies`, { method: 'POST' })).status).toBe(
      404,
    )
  })

  test('only people use them: a Bot run or an agent key is refused', async () => {
    expect((await gate(true, { agentRun: true }).request(path)).status).toBe(403)
    expect((await gate(true, { cli: 'agent' }).request(path)).status).toBe(403)
  })
})

describe('comment schema', () => {
  const ok = { quote: 'frete é grátis', body: 'Confirmar' }

  test('a comment holds a passage with words and up to 4,000 characters of text', () => {
    expect(createCommentSchema.parse(ok)).toEqual({ ...ok, prefix: '', suffix: '' })
    expect(createCommentSchema.safeParse({ ...ok, quote: ' … ' }).success).toBe(false)
    expect(createCommentSchema.safeParse({ ...ok, body: ' ' }).success).toBe(false)
    expect(
      createCommentSchema.safeParse({ ...ok, body: 'a'.repeat(COMMENT_LIMITS.body + 1) }).success,
    ).toBe(false)
    expect(createCommentSchema.safeParse({ ...ok, prefix: 'a'.repeat(33) }).success).toBe(false)
    expect(createCommentSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false)
  })
})

test("a person's comments are erased before the deliverables and projects they sit in", () => {
  const names = MEXERICA_TEAM_DATA.map((entry) => entry.collection)
  const at = names.indexOf('mexerica_deliverable_comments')

  expect(at).toBeGreaterThanOrEqual(0)
  expect(at).toBeLessThan(names.indexOf('mexerica_project_deliverables'))
  expect(at).toBeLessThan(names.indexOf('mexerica_projects'))
  const entry = MEXERICA_TEAM_DATA[at]

  expect(entry?.eraseTeam).toBeDefined()
  expect(entry?.eraseAccount).toBeDefined()
})

describe('listing comments', () => {
  const anchor = { quote: 'frete é grátis', prefix: '', suffix: '' }
  const row = (number: number, body: string): DeliverableCommentDoc => ({
    _id: `c${String(number)}`,
    teamId: 'team-1',
    projectId: id,
    deliverableId: id,
    number,
    anchor,
    body,
    author: { by: 'person', userId: 'ana' },
    replies: [],
    status: 'open',
    resolvedBy: null,
    resolvedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })

  function setup(rows: DeliverableCommentDoc[]) {
    let reads = 0
    const deliverable = {
      get content() {
        reads += 1

        return 'O frete é grátis acima de R$ 200. '.repeat(5_000)
      },
    }
    const project = {
      _id: id,
      teamId: 'team-1',
      visibility: 'team',
      memberIds: [],
      createdBy: 'ana',
    }
    const deps = {
      projects: { ...untouched, get: () => Promise.resolve(project) },
      deliverables: { get: () => Promise.resolve(deliverable) },
      comments: {
        list: (_t: string, _p: string, _d: string, query: { after?: number; limit: number }) =>
          Promise.resolve(
            rows.filter((item) => item.number > (query.after ?? 0)).slice(0, query.limit),
          ),
      },
      now: () => new Date(),
    } as unknown as CommentDeps

    return { deps, reads: () => reads }
  }
  const actor = { teamId: 'team-1', userId: 'ana', role: 'EDITOR' as const }

  test('reads and folds the text once for every comment of the page', async () => {
    const many = Array.from({ length: COMMENT_LIMITS.perDeliverable }, (_, n) => row(n + 1, 'ok'))
    const { deps, reads } = setup(many)
    const page = await listComments(deps, actor, id, id)

    expect(page.items).toHaveLength(COMMENT_PAGE.count)
    expect(page.items.every((item) => !item.detached)).toBe(true)
    expect(reads()).toBe(1)
  })

  test('pages by count and by characters, and says where the next page starts', async () => {
    const many = Array.from({ length: 101 }, (_, n) => row(n + 1, 'ok'))
    const first = await listComments(setup(many).deps, actor, id, id)

    expect(first.items).toHaveLength(COMMENT_PAGE.count)
    expect(first.next).toBe(COMMENT_PAGE.count)
    const rest = await listComments(setup(many).deps, actor, id, id, { after: first.next ?? 0 })

    expect(rest.items.map((item) => item.number)).toEqual([101])
    expect(rest.next).toBeNull()
    const big = [1, 2, 3].map((n) => row(n, 'x'.repeat(COMMENT_PAGE.chars * 0.6)))
    const heavy = await listComments(setup(big).deps, actor, id, id)

    expect(heavy.items.map((item) => item.number)).toEqual([1])
    expect(heavy.next).toBe(1)
  })
})

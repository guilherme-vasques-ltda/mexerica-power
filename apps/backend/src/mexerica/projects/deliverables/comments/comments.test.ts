import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { MEXERICA_TEAM_DATA } from '@/mexerica/team-data/registry'

import { createDeliverableRoutes } from '../routes'

import { COMMENT_LIMITS, createCommentSchema } from './schema'

import type { ProjectStore } from '../../store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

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

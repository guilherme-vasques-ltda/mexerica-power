import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { MEXERICA_TEAM_DATA } from '@/mexerica/team-data/registry'

import { canChangeDeliverable, canCreateDeliverable } from './access'
import { createDeliverableRoutes } from './routes'

import type { ProjectDoc } from '../schema'
import type { ProjectStore } from '../store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const project = {
  visibility: 'team',
  createdBy: 'ana',
  memberIds: [],
} satisfies Pick<ProjectDoc, 'visibility' | 'createdBy' | 'memberIds'>
const written = (userId: string) => ({ source: { by: 'person' as const, userId } })

describe('who writes deliverables', () => {
  test('anyone who sees the project and is not a viewer creates', () => {
    expect(canCreateDeliverable(project, 'bia', 'EDITOR')).toBe(true)
    expect(canCreateDeliverable(project, 'bia', 'VIEWER')).toBe(false)
    expect(
      canCreateDeliverable({ ...project, visibility: 'private' }, 'bia', 'ADMINISTRATOR'),
    ).toBe(false)
  })

  test('the author or whoever edits the project changes it', () => {
    expect(canChangeDeliverable(project, written('bia'), 'bia', 'EDITOR')).toBe(true)
    expect(canChangeDeliverable(project, written('ana'), 'bia', 'EDITOR')).toBe(false)
    expect(canChangeDeliverable(project, written('bia'), 'ana', 'EDITOR')).toBe(true)
    expect(canChangeDeliverable(project, written('ana'), 'caio', 'ADMINISTRATOR')).toBe(true)
    expect(canChangeDeliverable(project, written('bia'), 'bia', 'VIEWER')).toBe(false)
    expect(canChangeDeliverable(project, written(''), '', 'EDITOR')).toBe(false)
  })
})

const untouched: ProjectStore = {
  list: () => Promise.reject(new Error('unused')),
  get: () => Promise.reject(new Error('unused')),
  insert: () => Promise.reject(new Error('unused')),
  update: () => Promise.reject(new Error('unused')),
  remove: () => Promise.reject(new Error('unused')),
}

function gate(on: boolean, who: { agentRun?: boolean; cli?: 'agent' } = {}) {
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
  app.route('/', createDeliverableRoutes({ projects: untouched, enabled: () => on }))

  return app
}

const id = '00000000-0000-4000-8000-000000000000'
const post = (body: string) => ({
  method: 'POST',
  body,
  headers: { 'content-type': 'application/json' },
})

describe('deliverable routes', () => {
  test('switched off, they answer 404 before reading anything', async () => {
    const res = await gate(false).request(`/${id}`)

    expect(res.status).toBe(404)
  })

  test('only people use them: a Bot run or an agent key is refused', async () => {
    expect((await gate(true, { agentRun: true }).request(`/${id}`)).status).toBe(403)
    expect((await gate(true, { cli: 'agent' }).request(`/${id}`)).status).toBe(403)
  })

  test('a body over 256 KB is refused before it is read', async () => {
    const res = await gate(true).request(`/${id}`, post('x'.repeat(256 * 1024 + 1)))

    expect(res.status).toBe(413)
  })
})

test("a person's deliverables are erased before the projects they sit in", () => {
  const names = MEXERICA_TEAM_DATA.map((entry) => entry.collection)

  expect(names.indexOf('mexerica_project_deliverables')).toBeGreaterThanOrEqual(0)
  expect(names.indexOf('mexerica_project_deliverables')).toBeLessThan(
    names.indexOf('mexerica_projects'),
  )
})

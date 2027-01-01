import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { projectCapabilities } from '@/mexerica/projects/capabilities'

import { createWorkflowRoutes } from './routes'

import type { TeamAuthVariables } from '@/mexerica/projects/route-env'
import type { ProjectDeps } from '@/mexerica/projects/service'
import type { ProjectStore } from '@/mexerica/projects/store'

const emptyStore: ProjectStore = {
  list: async () => [],
  get: async () => null,
  insert: async () => true,
  update: async () => null,
  remove: async () => false,
}

const deps: ProjectDeps = {
  store: emptyStore,
  memberIds: async () => [],
  now: () => new Date('2026-12-20T12:00:00.000Z'),
  keepAreaOfViewers: async () => {},
  removeNotes: async () => {},
}

const PROJECT = '00000000-0000-4000-8000-000000000000'

describe('workflow contract', () => {
  test('announces projectWorkflows only when the flag is on', () => {
    expect(projectCapabilities(false, false, false, false, false, false)).not.toHaveProperty(
      'projectWorkflows',
    )
    expect(projectCapabilities(false, false, false, false, false, true).projectWorkflows).toBe(1)
  })

  test('answers not found on every workflow route while the flag is off', async () => {
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('teamId', 'team-1')
      c.set('userId', 'user-1')
      c.set('teamRole', 'EDITOR')
      await next()
    })
    app.route(
      '/',
      createWorkflowRoutes(deps, () => false),
    )
    for (const [method, path] of [
      ['GET', `/${PROJECT}/workflows`],
      ['POST', `/${PROJECT}/workflows`],
      ['GET', `/${PROJECT}/workflows/workflow-templates`],
      ['POST', `/${PROJECT}/workflows/runs/0123456789abcdef01234567/pause`],
      ['POST', `/${PROJECT}/workflows/runs/0123456789abcdef01234567/handoff-preview`],
    ] as const) {
      const res = await app.request(path, {
        method,
        ...(method === 'POST'
          ? { body: '{}', headers: { 'content-type': 'application/json' } }
          : {}),
      })

      expect(res.status).toBe(404)
    }
  })
})

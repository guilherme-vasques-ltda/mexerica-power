import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { createCloudWorkRoutes } from './routes'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const projectId = '6a58e1d3-f6f5-403d-86d7-14f990c0e145'

function fixture(signedIn = true, ownsProject = false) {
  const calls: string[] = []
  const routes = createCloudWorkRoutes({
    project: async (teamId, id) => {
      calls.push(`project:${teamId}:${id}`)

      return {
        createdBy: ownsProject ? 'person' : 'someone-else',
        visibility: 'private',
        memberIds: [],
      }
    },
    availability: async (teamId, userId) => {
      calls.push(`available:${teamId}:${userId}`)

      return { available: false, reason: 'off', hoursLeft: 0 }
    },
    work: async ({ teamId, userId, projectId }) => {
      calls.push(`work:${teamId}:${userId}:${projectId}`)

      return []
    },
    createBase: async (teamId, userId, name) => {
      calls.push(`base:${teamId}:${userId}:${name}`)
    },
    giveKeys: async () => undefined,
    control: async ({ userId, teamId, projectId }, sessionId, action) => {
      calls.push(`control:${teamId}:${userId}:${projectId}:${sessionId}:${action}`)
    },
  })
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.use('*', async (c, next) => {
    c.set('teamId', 'team')
    c.set('userId', 'person')
    if (signedIn) c.set('sessionId', 'app-signin')
    await next()
  })
  app.onError((error, c) =>
    error instanceof AppError ? c.body(null, error.status) : c.body(null, 500),
  )
  app.route('/cloud-work', routes)

  return { app, calls }
}

describe('cloud work status', () => {
  test('checks no project details from the composer and marks the cloud off', async () => {
    const { app, calls } = fixture()
    const response = await app.request('/cloud-work')

    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await response.json()).toEqual({
      availability: { available: false, reason: 'off', hoursLeft: 0 },
      work: [],
      canSend: true,
    })
    expect(calls).toEqual(['available:team:person'])
  })

  test('only forwards an explicit control for a project this account sees', async () => {
    const denied = fixture()
    const allowed = fixture(true, true)
    const path = `/cloud-work/${projectId}/${projectId}/resume`

    expect((await denied.app.request(path, { method: 'POST' })).status).toBe(404)
    expect(denied.calls).toEqual([`project:team:${projectId}`])
    expect((await allowed.app.request(path, { method: 'POST' })).status).toBe(202)
    expect(allowed.calls).toEqual([
      `project:team:${projectId}`,
      `control:team:person:${projectId}:${projectId}:resume`,
    ])
  })

  test('does not read work or availability for another person’s private project', async () => {
    const { app, calls } = fixture()
    const response = await app.request(`/cloud-work?projectId=${projectId}`)

    expect(response.status).toBe(404)
    expect(calls).toEqual([`project:team:${projectId}`])
  })

  test('makes a base only for who asks, in an app, and with a name', async () => {
    const ask = (app: ReturnType<typeof fixture>['app'], body: object) =>
      app.request('/cloud-work/base', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    const { app, calls } = fixture()
    const outside = fixture(false)

    expect((await ask(app, { name: ' Base ' })).status).toBe(202)
    expect(calls).toEqual(['base:team:person:Base'])
    expect((await ask(app, { name: 'Base', userId: 'other' })).status).toBe(400)
    expect((await ask(outside.app, { name: 'Base' })).status).toBe(403)
    expect(outside.calls).toEqual([])
  })

  test('refuses requests without an app session before any reads', async () => {
    const { app, calls } = fixture(false)

    expect((await app.request('/cloud-work')).status).toBe(403)
    expect(calls).toEqual([])
  })
})

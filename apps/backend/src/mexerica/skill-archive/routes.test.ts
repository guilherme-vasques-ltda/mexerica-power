// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { errorHandler } from '@/lib/errors'
import { teamSkillsRoutes } from '@/routes/team-skills'

import type { NuphosTeamRole } from '@/lib/identity'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

function request(path: string, role: NuphosTeamRole, session: boolean, body: unknown = {}) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', '64b5f1c2e4b0a1d2c3e4f501')
    c.set('userId', '64b5f1c2e4b0a1d2c3e4f502')
    c.set('teamRole', role)
    if (session) c.set('sessionId', 'signed-in')
    await next()
  })
  app.route('/skills', teamSkillsRoutes)

  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('Skills archive gates', () => {
  test('a team viewer cannot archive or confirm a pending archive', async () => {
    for (const suffix of ['', '/status']) {
      const response = await request(`/skills/archive${suffix}`, 'VIEWER', true)

      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({ error: { code: 'forbidden' } })
    }
  })

  test('requires a human app session regardless of scope or role', async () => {
    for (const path of ['/skills/archive', '/skills/archive/status?scope=personal']) {
      const response = await request(path, 'ADMINISTRATOR', false)

      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({ error: { code: 'session_required' } })
    }
  })

  test('personal Skills are available to their signed-in owner, with bounded input', async () => {
    const response = await request('/skills/archive?scope=personal', 'VIEWER', true, {
      archived: true,
      mutationId: crypto.randomUUID(),
      targets: Array.from({ length: 51 }, () => ({ name: 'one', version: '0:' })),
    })

    expect(response.status).toBe(400)
  })

  test('the server switch disables changes', async () => {
    const previous = config.mexericaSkillArchive

    config.mexericaSkillArchive = false
    try {
      const response = await request('/skills/archive?scope=personal', 'VIEWER', true)

      expect(response.status).toBe(404)
    } finally {
      config.mexericaSkillArchive = previous
    }
  })
})

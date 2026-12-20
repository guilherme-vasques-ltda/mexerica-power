import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { byCodeUnit } from '@/lib/agent/sort-order'
import { errorHandler } from '@/lib/errors'

import { gateNewTeamSkill, heldSkillNames, useSkillApproval } from './gate'
import { skillRevision, teamOfSkillScope } from './policy'
import { createSkillApprovalRoutes, skillApprovalCapabilities } from './routes'
import { memorySkillApprovalStore } from './store'

import type { SkillApprovalRouteDeps, SkillPackageFile } from './routes'

const TEAM = '64f1a2b3c4d5e6f7a8b9c0d1'
const SCOPE = `teams/${TEAM}`
const ADMIN = '64f1a2b3c4d5e6f7a8b9c0aa'
const MEMBER = '64f1a2b3c4d5e6f7a8b9c0bb'
const desktop = (userId: string) => ({ userId, source: 'desktop' })

const store = memorySkillApprovalStore()
let enabled = true
const restore = useSkillApproval({ enabled: () => enabled, store })

afterAll(restore)

beforeEach(() => {
  store.policies.clear()
  store.skills.clear()
  enabled = true
})

const held = async () => [...(await heldSkillNames(SCOPE))]

describe('the three policies on a new team skill', () => {
  test('allow (the default) lets it run at once, as before', async () => {
    await gateNewTeamSkill(SCOPE, 'notes', true, desktop(MEMBER))
    expect(await held()).toEqual([])
  })

  test('require approval holds it, whoever saved it: a member, an administrator or a Bot', async () => {
    store.policies.set(TEAM, 'require_approval')
    await gateNewTeamSkill(SCOPE, 'from-member', true, desktop(MEMBER))
    await gateNewTeamSkill(SCOPE, 'from-admin', true, desktop(ADMIN))
    await gateNewTeamSkill(SCOPE, 'from-bot', true, { userId: ADMIN, source: 'agent' })

    expect((await held()).sort(byCodeUnit)).toEqual(['from-admin', 'from-bot', 'from-member'])
    expect(store.skills.get(`${SCOPE}|from-bot`)).toMatchObject({
      teamId: TEAM,
      requestedBy: ADMIN,
      source: 'agent',
    })
  })

  test('block refuses to install it', async () => {
    store.policies.set(TEAM, 'block')
    const refused = gateNewTeamSkill(SCOPE, 'notes', true, desktop(ADMIN))

    await expect(refused).rejects.toMatchObject({ status: 403, code: 'skill_policy_blocked' })
    expect(await held()).toEqual([])
  })

  test('a change to a skill that exists passes under every policy', async () => {
    for (const policy of ['require_approval', 'block'] as const) {
      store.policies.set(TEAM, policy)
      await gateNewTeamSkill(SCOPE, 'notes', false, desktop(MEMBER))
    }
    expect(await held()).toEqual([])
  })

  test('personal and global skills have no team policy', async () => {
    store.policies.set(TEAM, 'block')
    await gateNewTeamSkill(`${SCOPE}/users/${MEMBER}`, 'mine', true, desktop(MEMBER))
    await gateNewTeamSkill('global', 'shared', true, desktop(ADMIN))
    expect(teamOfSkillScope(`${SCOPE}/users/${MEMBER}`)).toBeNull()
    expect(teamOfSkillScope(SCOPE)).toBe(TEAM)
  })

  test('a name saved again under allow drops a hold its failed first save left', async () => {
    store.policies.set(TEAM, 'require_approval')
    await gateNewTeamSkill(SCOPE, 'notes', true, desktop(MEMBER))
    store.policies.set(TEAM, 'allow')
    await gateNewTeamSkill(SCOPE, 'notes', true, desktop(MEMBER))
    expect(await held()).toEqual([])
  })

  test('with the switch off nothing is held or refused, and holds are not read', async () => {
    store.policies.set(TEAM, 'block')
    enabled = false
    await gateNewTeamSkill(SCOPE, 'notes', true, desktop(MEMBER))
    store.skills.set(`${SCOPE}|old`, {
      scope: SCOPE,
      teamId: TEAM,
      name: 'old',
      requestedBy: MEMBER,
      source: 'desktop',
      requestedAt: new Date(),
    })
    expect(await held()).toEqual([])
  })
})

const files: Record<string, SkillPackageFile[]> = {}
const removed: { name: string; userId: string; etags: Record<string, string> }[] = []

type Caller = {
  role: 'ADMINISTRATOR' | 'EDITOR' | 'VIEWER'
  userId?: string
  session?: boolean
  agentRun?: boolean
  cliToken?: boolean
}

function server(caller: Caller, on = true) {
  const deps: SkillApprovalRouteDeps = {
    enabled: () => on,
    store: () => store,
    files: async (_scope, name) => files[name] ?? [],
    hold: async () => ({ [Symbol.asyncDispose]: async () => {} }),
    remove: async (_scope, name, userId, etags) => {
      removed.push({ name, userId, etags })
      delete files[name]
    },
  }
  const app = new Hono()

  app.use('*', async (c, next) => {
    c.set('teamId' as never, TEAM)
    c.set('userId' as never, caller.userId ?? ADMIN)
    c.set('teamRole' as never, caller.role)
    if (caller.session !== false) c.set('sessionId' as never, 'session-1')
    if (caller.agentRun) c.set('agentRun' as never, true)
    if (caller.cliToken) c.set('cliToken' as never, { kind: 'cli' })
    await next()
  })
  app.route('/a', createSkillApprovalRoutes(deps))
  app.onError(errorHandler)

  return app
}

const admin = () => server({ role: 'ADMINISTRATOR' })
const send = (app: Hono, method: string, path: string, body?: unknown) =>
  app.request(`/a${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

function waiting(name: string, etag: string, minutesAgo: number) {
  files[name] = [{ key: `skills/${name}/SKILL.md`, size: 10, etag }]
  store.skills.set(`${SCOPE}|${name}`, {
    scope: SCOPE,
    teamId: TEAM,
    name,
    requestedBy: MEMBER,
    source: name === 'bot-made' ? 'agent' : 'desktop',
    requestedAt: new Date(Date.now() - minutesAgo * 60_000),
  })
}

const revisionOf = (name: string) =>
  skillRevision(Object.fromEntries((files[name] ?? []).map((f) => [f.key, f.etag])))

describe('the approval routes', () => {
  beforeEach(() => {
    for (const name of Object.keys(files)) delete files[name]
    removed.length = 0
  })

  test('capabilities: announced when on; an old app reads nothing new and an off server is 404', async () => {
    expect(skillApprovalCapabilities(true)).toEqual({
      skillApproval: 1,
      policies: ['allow', 'require_approval', 'block'],
    })
    expect(skillApprovalCapabilities(false)).toEqual({})
    expect(
      await (await send(server({ role: 'VIEWER' }, false), 'GET', '/capabilities')).json(),
    ).toEqual({})
    expect((await send(server({ role: 'ADMINISTRATOR' }, false), 'GET', '')).status).toBe(404)
  })

  test('the queue lists the oldest first, one revision each, and skips a deleted skill', async () => {
    store.policies.set(TEAM, 'require_approval')
    waiting('second', 'e2', 1)
    waiting('first', 'e1', 5)
    waiting('bot-made', 'e3', 0)
    waiting('gone', 'e4', 3)
    delete files.gone

    const body = (await (
      await send(server({ role: 'VIEWER', userId: MEMBER }), 'GET', '')
    ).json()) as {
      policy: string
      canDecide: boolean
      pending: { name: string; byBot: boolean; revision: string; files: unknown[] }[]
    }

    expect(body.policy).toBe('require_approval')
    expect(body.canDecide).toBe(false)
    expect(body.pending.map((p) => p.name)).toEqual(['first', 'second', 'bot-made'])
    expect(body.pending[2]?.byBot).toBe(true)
    expect(body.pending[0]?.revision).toBe(revisionOf('first'))
    expect(body.pending[0]?.files).toEqual([{ key: 'skills/first/SKILL.md', size: 10 }])
  })

  test('only an administrator changes the policy', async () => {
    for (const role of ['EDITOR', 'VIEWER'] as const) {
      const res = await send(server({ role, userId: MEMBER }), 'PUT', '/policy', {
        policy: 'block',
      })

      expect(res.status).toBe(403)
    }
    expect(store.policies.get(TEAM)).toBeUndefined()

    const res = await send(admin(), 'PUT', '/policy', { policy: 'block' })

    expect(res.status).toBe(200)
    expect(store.policies.get(TEAM)).toBe('block')
    expect((await send(admin(), 'PUT', '/policy', { policy: 'maybe' })).status).toBe(400)
  })

  test('a Bot, a task or a CLI token never approves, declines or changes the policy', async () => {
    waiting('notes', 'e1', 1)
    const callers: Caller[] = [
      { role: 'ADMINISTRATOR', agentRun: true },
      { role: 'ADMINISTRATOR', cliToken: true },
      { role: 'ADMINISTRATOR', session: false },
    ]

    for (const caller of callers) {
      const app = server(caller)
      const decision = { name: 'notes', revision: revisionOf('notes') }

      expect((await send(app, 'POST', '/approve', decision)).status).toBe(403)
      expect((await send(app, 'POST', '/decline', decision)).status).toBe(403)
      expect((await send(app, 'PUT', '/policy', { policy: 'allow' })).status).toBe(403)
    }
    expect(await held()).toEqual(['notes'])
    expect(removed).toEqual([])
  })

  test('an editor cannot approve', async () => {
    waiting('notes', 'e1', 1)
    const res = await send(server({ role: 'EDITOR', userId: MEMBER }), 'POST', '/approve', {
      name: 'notes',
      revision: revisionOf('notes'),
    })

    expect(res.status).toBe(403)
    expect(await held()).toEqual(['notes'])
  })

  test('approving releases exactly the version reviewed', async () => {
    waiting('notes', 'e1', 1)
    const reviewed = revisionOf('notes')

    files.notes = [{ key: 'skills/notes/SKILL.md', size: 12, etag: 'e1-changed' }]
    const stale = await send(admin(), 'POST', '/approve', { name: 'notes', revision: reviewed })

    expect(stale.status).toBe(409)
    expect(await held()).toEqual(['notes'])

    const ok = await send(admin(), 'POST', '/approve', {
      name: 'notes',
      revision: revisionOf('notes'),
    })

    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ name: 'notes', decision: 'approved' })
    expect(await held()).toEqual([])
    expect(
      (await send(admin(), 'POST', '/approve', { name: 'notes', revision: revisionOf('notes') }))
        .status,
    ).toBe(404)
  })

  test('declining deletes the reviewed version and its hold', async () => {
    waiting('notes', 'e1', 1)
    const res = await send(admin(), 'POST', '/decline', {
      name: 'notes',
      revision: revisionOf('notes'),
    })

    expect(res.status).toBe(200)
    expect(removed).toEqual([
      { name: 'notes', userId: ADMIN, etags: { 'skills/notes/SKILL.md': 'e1' } },
    ])
    expect(await held()).toEqual([])
  })

  test('a skill that is not waiting cannot be approved', async () => {
    files.notes = [{ key: 'skills/notes/SKILL.md', size: 10, etag: 'e1' }]
    const res = await send(admin(), 'POST', '/approve', {
      name: 'notes',
      revision: revisionOf('notes'),
    })

    expect(res.status).toBe(404)
  })
})

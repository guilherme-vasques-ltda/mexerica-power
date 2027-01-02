import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { byCodeUnit } from '@/lib/agent/sort-order'
import { errorHandler } from '@/lib/errors'

import { editView } from './edits'
import {
  gateNewTeamSkill,
  gateSkillDelete,
  gateSkillReplay,
  gateTeamSkillWrite,
  heldSkillNames,
  useSkillApproval,
} from './gate'
import { skillRevision, teamOfSkillScope } from './policy'
import { createSkillApprovalRoutes, skillApprovalCapabilities } from './routes'
import { memorySkillApprovalStore } from './store'

import type { HeldEdit } from './policy'
import type { SkillApprovalRouteDeps, SkillPackageFile } from './routes'

const TEAM = '64f1a2b3c4d5e6f7a8b9c0d1'
const SCOPE = `teams/${TEAM}`
const ADMIN = '64f1a2b3c4d5e6f7a8b9c0aa'
const MEMBER = '64f1a2b3c4d5e6f7a8b9c0bb'
const OUTSIDER = '64f1a2b3c4d5e6f7a8b9c0cc'
/** A person signed in to the app, as the skill routes mark one. */
const desktop = (userId: string) => ({ userId, source: 'desktop', appSession: true })

const store = memorySkillApprovalStore()
let enabled = true
let pilot = true
let unreadable = false
let onRead: (() => void) | undefined
const restore = useSkillApproval({
  enabled: () => enabled,
  store,
  isAdmin: async (_teamId, userId) => userId === ADMIN,
})

afterAll(restore)

beforeEach(() => {
  store.policies.clear()
  store.skills.clear()
  enabled = true
  pilot = true
  unreadable = false
  onRead = undefined
})

const held = async () => [...(await heldSkillNames(SCOPE))]

describe('the three policies on a new team skill', () => {
  test('allow (the default) lets it run at once, as before', async () => {
    await gateNewTeamSkill(SCOPE, 'notes', desktop(MEMBER))
    expect(await held()).toEqual([])
  })

  test('require approval holds it, whoever saved it: a member, an administrator or a Bot', async () => {
    store.policies.set(TEAM, 'require_approval')
    await gateNewTeamSkill(SCOPE, 'from-member', desktop(MEMBER))
    await gateNewTeamSkill(SCOPE, 'from-admin', desktop(ADMIN))
    await gateNewTeamSkill(SCOPE, 'from-bot', { userId: ADMIN, source: 'agent' })

    expect((await held()).sort(byCodeUnit)).toEqual(['from-admin', 'from-bot', 'from-member'])
    expect(store.skills.get(`${SCOPE}|from-bot`)).toMatchObject({
      teamId: TEAM,
      requestedBy: ADMIN,
      source: 'agent',
    })
  })

  test('block refuses to install it', async () => {
    store.policies.set(TEAM, 'block')
    const refused = gateNewTeamSkill(SCOPE, 'notes', desktop(ADMIN))

    await expect(refused).rejects.toMatchObject({ status: 403, code: 'skill_policy_blocked' })
    expect(await held()).toEqual([])
  })

  test('personal and global skills have no team policy', async () => {
    store.policies.set(TEAM, 'block')
    await gateNewTeamSkill(`${SCOPE}/users/${MEMBER}`, 'mine', desktop(MEMBER))
    await gateNewTeamSkill('global', 'shared', desktop(ADMIN))
    expect(teamOfSkillScope(`${SCOPE}/users/${MEMBER}`)).toBeNull()
    expect(teamOfSkillScope(SCOPE)).toBe(TEAM)
  })

  test('a name saved again under allow drops a hold its failed first save left', async () => {
    store.policies.set(TEAM, 'require_approval')
    await gateNewTeamSkill(SCOPE, 'notes', desktop(MEMBER))
    store.policies.set(TEAM, 'allow')
    await gateNewTeamSkill(SCOPE, 'notes', desktop(MEMBER))
    expect(await held()).toEqual([])
  })

  test('with the switch off nothing is held or refused, and holds are not read', async () => {
    store.policies.set(TEAM, 'block')
    enabled = false
    await gateNewTeamSkill(SCOPE, 'notes', desktop(MEMBER))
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

describe('a change to a team skill that exists', () => {
  const approved = { 'skills/notes/SKILL.md': 'e1' }
  const change = {
    writes: [{ key: 'skills/notes/SKILL.md', body: Buffer.from('# Two') }],
    removeKeys: new Set<string>(),
  }
  const edit = (actor: { userId: string | null; source: string; appSession?: boolean }) =>
    gateTeamSkillWrite(SCOPE, 'notes', approved, change, actor)

  test('allow lets anyone change it, as before', async () => {
    expect(await edit(desktop(MEMBER))).toBeNull()
    expect(await edit({ userId: MEMBER, source: 'agent' })).toBeNull()
    expect(store.skills.size).toBe(0)
  })

  test('an administrator in the app changes it directly under every policy', async () => {
    for (const policy of ['require_approval', 'block'] as const) {
      store.policies.set(TEAM, policy)
      expect(await edit(desktop(ADMIN))).toBeNull()
      expect(await edit({ userId: null, source: 'admin' })).toBeNull()
    }
    expect(store.skills.size).toBe(0)
  })

  test('block refuses a member, and a Bot even for an administrator', async () => {
    store.policies.set(TEAM, 'block')
    for (const actor of [
      desktop(MEMBER),
      { userId: ADMIN, source: 'agent' },
      { userId: MEMBER, source: 'import' },
    ])
      await expect(edit(actor)).rejects.toMatchObject({ status: 403, code: 'skill_edit_blocked' })
    expect(store.skills.size).toBe(0)
  })

  test("an administrator's task, Bot run, CLI token or import outside the app is a member", async () => {
    store.policies.set(TEAM, 'block')
    for (const actor of [
      { userId: ADMIN, source: 'desktop' },
      { userId: ADMIN, source: 'desktop', appSession: false },
      { userId: ADMIN, source: 'import' },
      { userId: ADMIN, source: 'agent', appSession: true },
    ])
      await expect(edit(actor)).rejects.toMatchObject({ status: 403, code: 'skill_edit_blocked' })
    expect(await edit({ userId: ADMIN, source: 'import', appSession: true })).toBeNull()
    expect(store.skills.size).toBe(0)
  })

  test('a skill still waiting as new changes in place and is reviewed again', async () => {
    store.policies.set(TEAM, 'require_approval')
    waitingAsNew('notes')
    expect(await edit(desktop(MEMBER))).toBeNull()
    store.policies.set(TEAM, 'block')
    expect(await edit(desktop(MEMBER))).toBeNull()
    expect(store.skills.get(`${SCOPE}|notes`)?.edit).toBeUndefined()
  })

  test('personal skills and the switch off are not affected', async () => {
    store.policies.set(TEAM, 'block')
    expect(
      await gateTeamSkillWrite(
        `${SCOPE}/users/${MEMBER}`,
        'notes',
        approved,
        change,
        desktop(MEMBER),
      ),
    ).toBeNull()
    enabled = false
    expect(await edit(desktop(MEMBER))).toBeNull()
  })

  test('the review view marks what the change adds, changes and removes, and names that version', () => {
    const held: HeldEdit = {
      base: [],
      changed: [
        { key: 'skills/notes/SKILL.md', size: 7, etag: 'k1' },
        { key: 'skills/notes/new.md', size: 3, etag: 'k2' },
      ],
      removed: ['skills/notes/old.md'],
    }
    const live = [
      { key: 'skills/notes/SKILL.md', size: 5, etag: 'e1' },
      { key: 'skills/notes/old.md', size: 4, etag: 'e2' },
      { key: 'skills/notes/same.md', size: 2, etag: 'e3' },
    ]
    const view = editView(held, live)

    expect(view.files).toEqual([
      { key: 'skills/notes/SKILL.md', size: 7 },
      { key: 'skills/notes/new.md', size: 3 },
      { key: 'skills/notes/same.md', size: 2 },
    ])
    expect(view.changes).toEqual([
      { key: 'skills/notes/SKILL.md', change: 'changed' },
      { key: 'skills/notes/new.md', change: 'added' },
      { key: 'skills/notes/old.md', change: 'removed' },
    ])
    expect(editView(held, live).revision).toBe(view.revision)
    expect(editView(held, [...live.slice(0, 2), { ...live[2]!, etag: 'e4' }]).revision).not.toBe(
      view.revision,
    )
    expect(
      editView({ ...held, changed: [{ ...held.changed[0]!, etag: 'k9' }, held.changed[1]!] }, live)
        .revision,
    ).not.toBe(view.revision)
  })
})

function waitingAsNew(name: string) {
  store.skills.set(`${SCOPE}|${name}`, {
    scope: SCOPE,
    teamId: TEAM,
    name,
    requestedBy: MEMBER,
    source: 'desktop',
    requestedAt: new Date(),
  })
}

const files: Record<string, SkillPackageFile[]> = {}
const removed: { name: string; userId: string; etags: Record<string, string> }[] = []
const applied: { edit: HeldEdit; userId: string; etags: Record<string, string> }[] = []
const dropped: HeldEdit[] = []

type Caller = {
  role: 'ADMINISTRATOR' | 'EDITOR' | 'VIEWER'
  teamId?: string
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
    applyEdit: async (_scope, edit, userId, etags) => {
      applied.push({ edit, userId, etags })
    },
    dropEdit: async (_scope, edit) => {
      dropped.push(edit)
    },
    showsProposals: (teamId) => teamId === TEAM && pilot,
    canReadConversation: async (sessionId, userId) => sessionId === 'chat-1' && userId !== OUTSIDER,
    text: async (_scope, key, kept) => {
      if (unreadable) throw new Error('store down')
      onRead?.()

      return `${kept ? 'Send' : 'Prepare'} the message. (${key})`
    },
  }
  const app = new Hono()

  app.use('*', async (c, next) => {
    c.set('teamId' as never, caller.teamId ?? TEAM)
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
    applied.length = 0
    dropped.length = 0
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

      expect(
        (await send(app, 'POST', '/restore', { name: 'notes', base: 2, revision: 1 })).status,
      ).toBe(403)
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

  const restoreProofs = Array.from({ length: 5 }, (_, index) => index + 1).flatMap((round) =>
    ['other-team', 'non-admin', 'agent', 'stale'].map((kind) => ({ round, kind })),
  )

  test.each(restoreProofs)(
    'skill approval refuses $kind (round $round)',
    async ({ round, kind }) => {
      const name = `sample-${round}`

      waiting(name, 'initial', 1)
      const revision = revisionOf(name)
      const caller =
        kind === 'other-team'
          ? server({ role: 'ADMINISTRATOR', teamId: 'b'.repeat(24) })
          : kind === 'non-admin'
            ? server({ role: 'EDITOR', userId: OUTSIDER })
            : kind === 'agent'
              ? server({ role: 'ADMINISTRATOR', agentRun: true })
              : admin()

      if (kind === 'stale') files[name]![0]!.etag = 'updated'
      const result = await send(caller, 'POST', '/approve', { name, revision })

      expect(result.status).toBe(kind === 'stale' ? 409 : kind === 'other-team' ? 404 : 403)
      expect(await held()).toContain(name)
      expect(applied).toEqual([])
      expect(removed).toEqual([])
    },
  )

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

  const heldEdit: HeldEdit = {
    base: [{ key: 'skills/notes/SKILL.md', etag: 'e1' }],
    changed: [{ key: 'skills/notes/SKILL.md', size: 12, etag: 'k1' }],
    removed: [],
  }

  function editWaiting() {
    files.notes = [{ key: 'skills/notes/SKILL.md', size: 10, etag: 'e1' }]
    store.skills.set(`${SCOPE}|notes`, {
      scope: SCOPE,
      teamId: TEAM,
      name: 'notes',
      requestedBy: MEMBER,
      source: 'desktop',
      requestedAt: new Date(),
      edit: heldEdit,
    })
  }

  const editRevision = () => editView(heldEdit, files.notes ?? []).revision

  test('the queue lists a held change as a new version of the skill, with what it changes', async () => {
    editWaiting()
    waiting('fresh', 'e9', 5)
    const body = (await (await send(admin(), 'GET', '')).json()) as {
      pending: { name: string; kind: string; changes?: unknown; files: unknown; revision: string }[]
    }

    expect(body.pending.map((p) => [p.name, p.kind])).toEqual([
      ['fresh', 'new'],
      ['notes', 'edit'],
    ])
    expect(body.pending[1]).toMatchObject({
      files: [{ key: 'skills/notes/SKILL.md', size: 12 }],
      changes: [{ key: 'skills/notes/SKILL.md', change: 'changed' }],
      revision: editRevision(),
    })
    expect(await held()).toEqual(['fresh'])
  })

  test('approving a held change writes it over the approved version it was reviewed against', async () => {
    editWaiting()
    const res = await send(admin(), 'POST', '/approve', { name: 'notes', revision: editRevision() })

    expect(res.status).toBe(200)
    expect(applied).toEqual([
      { edit: heldEdit, userId: ADMIN, etags: { 'skills/notes/SKILL.md': 'e1' } },
    ])
    expect(dropped).toEqual([heldEdit])
    expect(store.skills.size).toBe(0)
  })

  test('declining a held change keeps the approved version and drops the change', async () => {
    editWaiting()
    const res = await send(admin(), 'POST', '/decline', { name: 'notes', revision: editRevision() })

    expect(res.status).toBe(200)
    expect(removed).toEqual([])
    expect(applied).toEqual([])
    expect(dropped).toEqual([heldEdit])
    expect(files.notes).toHaveLength(1)
    expect(store.skills.size).toBe(0)
  })

  test('a held change whose approved version moved must be reviewed again', async () => {
    editWaiting()
    const reviewed = editRevision()

    files.notes = [{ key: 'skills/notes/SKILL.md', size: 10, etag: 'e2' }]
    expect(
      (await send(admin(), 'POST', '/approve', { name: 'notes', revision: reviewed })).status,
    ).toBe(409)
    expect(applied).toEqual([])
    expect(store.skills.size).toBe(1)
  })
})

describe('a delete, or a retry of a change already made', () => {
  const remove = (actor: { userId: string | null; source: string; appSession?: boolean }) =>
    gateSkillDelete({ scope: SCOPE, skillName: 'notes', actor })

  test('allow lets anyone delete, as before; personal skills have no policy', async () => {
    await remove({ userId: MEMBER, source: 'agent' })
    store.policies.set(TEAM, 'block')
    await gateSkillDelete({
      scope: `${SCOPE}/users/${MEMBER}`,
      skillName: 'notes',
      actor: { userId: MEMBER, source: 'agent' },
    })
  })

  test('hold and block refuse it for anyone but an administrator in the app', async () => {
    for (const policy of ['require_approval', 'block'] as const) {
      store.policies.set(TEAM, policy)
      for (const actor of [
        desktop(MEMBER),
        { userId: ADMIN, source: 'agent' },
        { userId: ADMIN, source: 'desktop' },
        { userId: ADMIN, source: 'import' },
      ])
        await expect(remove(actor)).rejects.toMatchObject({
          status: 403,
          code: 'skill_edit_blocked',
        })
      await remove(desktop(ADMIN))
      await remove({ userId: null, source: 'admin' })
    }
  })

  test('a skill still waiting as new can be deleted; one with a waiting change cannot', async () => {
    store.policies.set(TEAM, 'block')
    waitingAsNew('notes')
    await remove({ userId: MEMBER, source: 'agent' })
    store.skills.set(`${SCOPE}|notes`, {
      ...store.skills.get(`${SCOPE}|notes`)!,
      edit: { base: [], changed: [], removed: [] },
    })
    await expect(remove({ userId: MEMBER, source: 'agent' })).rejects.toMatchObject({
      code: 'skill_edit_blocked',
    })
  })

  test('a retry goes through the policy of now, and only for who made the change', async () => {
    const made = { actorUserId: MEMBER, source: 'desktop' }

    await gateSkillReplay(made, SCOPE, 'notes', desktop(MEMBER))
    store.policies.set(TEAM, 'require_approval')
    await expect(gateSkillReplay(made, SCOPE, 'notes', desktop(MEMBER))).rejects.toMatchObject({
      code: 'skill_edit_blocked',
    })
    store.policies.set(TEAM, 'allow')
    await expect(gateSkillReplay(made, SCOPE, 'notes', desktop(ADMIN))).rejects.toMatchObject({
      status: 409,
    })
    await expect(
      gateSkillReplay(made, SCOPE, 'notes', { userId: MEMBER, source: 'import' }),
    ).rejects.toMatchObject({ status: 409 })
  })
})

describe('more skills waiting than the queue shows at once', () => {
  /** Like the Mongo store: the queue is one page of 200. */
  const paged = { ...store, held: async (scope: string) => (await store.held(scope)).slice(0, 200) }

  test('the 201st new skill is still held from Bots and still changes in place as new', async () => {
    useSkillApproval({ enabled: () => true, store: paged, isAdmin: async () => false })
    store.policies.set(TEAM, 'require_approval')
    for (let i = 0; i <= 200; i++) {
      store.skills.set(`${SCOPE}|s${i}`, {
        scope: SCOPE,
        teamId: TEAM,
        name: `s${i}`,
        requestedBy: MEMBER,
        source: 'desktop',
        requestedAt: new Date(i),
      })
    }

    try {
      expect(await paged.held(SCOPE)).toHaveLength(200)
      expect((await heldSkillNames(SCOPE)).has('s200')).toBe(true)
      expect(
        await gateTeamSkillWrite(
          SCOPE,
          's200',
          { 'skills/s200/SKILL.md': 'e1' },
          { writes: [], removeKeys: new Set() },
          desktop(MEMBER),
        ),
      ).toBeNull()
      expect(store.skills.get(`${SCOPE}|s200`)?.edit).toBeUndefined()
      await gateSkillDelete({ scope: SCOPE, skillName: 's200', actor: desktop(MEMBER) })
    } finally {
      useSkillApproval({
        enabled: () => enabled,
        store,
        isAdmin: async (_teamId, userId) => userId === ADMIN,
      })
    }
  })
})

describe('the changes an Agent proposed in a conversation', () => {
  beforeEach(() => {
    for (const name of Object.keys(files)) delete files[name]
  })

  const proposed = (name: string, conversationId: string | undefined, size = 10) => {
    const key = `skills/${name}/SKILL.md`

    files[name] = [{ key, size, etag: 'e1' }]
    store.skills.set(`${SCOPE}|${name}`, {
      scope: SCOPE,
      teamId: TEAM,
      name,
      requestedBy: MEMBER,
      source: 'agent',
      requestedAt: new Date(),
      edit: { base: [{ key, etag: 'e1' }], changed: [{ key, size, etag: 'k1' }], removed: [] },
      ...(conversationId && { conversationId }),
    })
  }

  type Listed = {
    proposals: {
      name: string
      byBot: boolean
      revision: string
      instructions: { current: string; proposed: string } | null
    }[]
  }
  const read = async (userId = MEMBER, sessionId = 'chat-1') => {
    const res = await send(
      server({ role: 'VIEWER', userId }),
      'GET',
      `/proposals?sessionId=${sessionId}`,
    )

    return { status: res.status, body: (await res.json()) as Listed }
  }

  test('only this conversation, both instructions, and the revision the queue approves', async () => {
    proposed('late-orders', 'chat-1')
    proposed('stock', 'chat-1')
    proposed('elsewhere', 'chat-2')
    proposed('by-hand', undefined)

    const { body } = await read()

    expect(body.proposals.map((p) => p.name).sort(byCodeUnit)).toEqual(['late-orders', 'stock'])
    const late = body.proposals.find((p) => p.name === 'late-orders')!

    expect(late.byBot).toBe(true)
    expect(late.instructions?.current).toStartWith('Prepare')
    expect(late.instructions?.proposed).toStartWith('Send')
    const approved = await send(admin(), 'POST', '/approve', {
      name: 'late-orders',
      revision: late.revision,
    })

    expect(approved.status).toBe(200)
    expect((await read()).body.proposals.map((p) => p.name)).toEqual(['stock'])
    // A second approval of the same proposal, as from another window, finds nothing.
    expect(
      (await send(admin(), 'POST', '/approve', { name: 'late-orders', revision: late.revision }))
        .status,
    ).toBe(404)
  })

  test('a reader without the conversation, a team outside the pilot or an old switch gets nothing', async () => {
    proposed('late-orders', 'chat-1')

    for (const answer of [await read(OUTSIDER), await read(MEMBER, 'chat-9')]) {
      expect(answer.status).toBe(404)
      expect(JSON.stringify(answer.body)).not.toContain('late-orders')
    }
    pilot = false
    expect((await read()).status).toBe(404)
    pilot = true
    enabled = false
    expect(
      (await send(server({ role: 'VIEWER' }, false), 'GET', '/proposals?sessionId=chat-1')).status,
    ).toBe(404)
    const token = await send(
      server({ role: 'VIEWER', cliToken: true }),
      'GET',
      '/proposals?sessionId=chat-1',
    )

    expect(token.status).toBe(403)
  })

  test('no text when unreadable, too long or changed while it was read', async () => {
    proposed('late-orders', 'chat-1')
    unreadable = true
    expect((await read()).body.proposals[0]?.instructions).toBeNull()
    unreadable = false
    onRead = () => {
      files['late-orders'] = [{ key: 'skills/late-orders/SKILL.md', size: 10, etag: 'e2' }]
    }
    const changed = (await read()).body.proposals[0]!

    expect(changed.instructions).toBeNull()
    onRead = undefined
    expect((await read()).body.proposals[0]?.revision).not.toBe(changed.revision)
    proposed('late-orders', 'chat-1', 200_000)
    expect((await read()).body.proposals[0]?.instructions).toBeNull()
  })

  test('the gate records the conversation only when an Agent proposes', async () => {
    store.policies.set(TEAM, 'require_approval')
    const change = { writes: [], removeKeys: new Set<string>() }
    const before = { 'skills/notes/SKILL.md': 'e1' }

    await gateTeamSkillWrite(SCOPE, 'notes', before, change, {
      userId: MEMBER,
      source: 'agent',
      conversationId: 'chat-1',
    })
    expect(store.skills.get(`${SCOPE}|notes`)?.conversationId).toBe('chat-1')
    await gateTeamSkillWrite(SCOPE, 'notes', before, change, {
      ...desktop(MEMBER),
      conversationId: 'chat-1',
    })
    expect(store.skills.get(`${SCOPE}|notes`)?.conversationId).toBeUndefined()
  })
})

test('an edit that mixes people or conversations belongs to no conversation', async () => {
  const restoreStore = useSkillApproval({ enabled: () => true, store, isAdmin: async () => false })
  const change = { writes: [], removeKeys: new Set<string>() }
  const before = { 'skills/notes/SKILL.md': 'e1' }
  const agent = (conversationId: string) => ({ userId: MEMBER, source: 'agent', conversationId })
  const conversation = () => store.skills.get(`${SCOPE}|notes`)?.conversationId
  const save = (actor: Parameters<typeof gateTeamSkillWrite>[4]) =>
    gateTeamSkillWrite(SCOPE, 'notes', before, change, actor)

  store.skills.clear()
  store.policies.set(TEAM, 'require_approval')
  await save(agent('chat-1'))
  await save(agent('chat-1'))
  expect(conversation()).toBe('chat-1')
  await save(agent('chat-2'))
  expect(conversation()).toBeUndefined()
  await save(agent('chat-2'))
  expect(conversation()).toBeUndefined()
  store.skills.clear()
  await save(desktop(MEMBER))
  await save(agent('chat-1'))
  expect(conversation()).toBeUndefined()
  restoreStore()
})

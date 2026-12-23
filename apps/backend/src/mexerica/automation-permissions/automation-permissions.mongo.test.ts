// Automation permissions against a real MongoDB: who allows, what a run may do, and what ends it.
// Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { AUTOMATION_PERMISSIONS_TEAM_DATA } from '@/mexerica/team-data/automation-permissions-data'

import { automationOf, automationRun, rehearsalOf } from './decide'
import { createAutomationPermissionRoutes } from './routes'
import { MAX_PERMISSIONS, permissionBasis } from './rule'
import {
  automationPermissions,
  removeAutomationPermissions,
  setupAutomationPermissionIndexes,
} from './store'

import type { TeamAuthVariables } from '@/middleware/auth'

const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const trigger = new ObjectId()
const triggerId = trigger.toHexString()
const sessionId = `perm-${triggerId}`
const runtimeId = 'local_u_d'
const team = (members: string[]) =>
  teams().updateOne(
    { _id: new ObjectId(teamId) },
    {
      $set: {
        name: 'T',
        ownerID: new ObjectId(otherId),
        createdAt: new Date(),
        updatedAt: new Date(),
        members: members.map((id) => ({
          userId: new ObjectId(id),
          role: 'member',
          joinedAt: new Date(),
        })),
      } as never,
    },
    { upsert: true },
  )
const folder = { kind: 'save_folder', target: '/Users/ana/Reports' }

const turn = (extra = {}) => ({
  automationId: triggerId,
  teamId,
  userId,
  sessionId,
  endpoint: { runtimeId, provider: 'claude-code' },
  ...extra,
})
const write = (realPath?: string) => ({
  toolCallId: 't',
  title: 'Write',
  name: 'Write',
  kind: 'edit',
  ...(realPath ? { realPath } : {}),
})
/** What the automation of these tests is when a rehearsal of it starts. */
const basisNow = () =>
  permissionBasis({ messageTemplate: 'Save the report', targetSessionId: sessionId, runtimeId })
const inside = write('/Users/ana/Reports/may.md')

type As = {
  user?: string
  vars?: Record<string, unknown>
  fire?: NonNullable<Parameters<typeof createAutomationPermissionRoutes>[0]>
}

function app(as: As = {}) {
  const hono = new Hono<{ Variables: TeamAuthVariables }>()

  hono.onError((error, c) =>
    error instanceof AppError
      ? c.json({ code: error.code }, error.status as 400)
      : c.json({ code: String(error) }, 500),
  )
  hono.use('*', async (c, next) => {
    c.set('userId', as.user ?? userId)
    c.set('teamId', teamId)
    c.set('sessionId', 'signed-in')
    for (const [key, value] of Object.entries(as.vars ?? {})) c.set(key as never, value as never)
    await next()
  })
  hono.route('/', createAutomationPermissionRoutes(as.fire))

  return hono
}

const allow = (body: unknown, as?: Parameters<typeof app>[0]) =>
  app(as).request(`/${triggerId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

type Listed = { state: string; permissions: { id: string; target: string; current: boolean }[] }

const list = async () => (await (await app().request(`/${triggerId}`)).json()) as Listed

describe.skipIf(!process.env.TEST_MONGODB_URI)('automation permissions', () => {
  beforeAll(async () => {
    await connectDb()
    await setupAutomationPermissionIndexes()
  })
  const clear = async () => {
    await automationPermissions().deleteMany({ teamId })
    await agentTriggers().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
  }

  afterAll(async () => {
    await clear()
    await closeDb()
  })
  beforeEach(async () => {
    await clear()
    await team([userId, otherId])
    await agentConversations().insertOne({
      sessionId,
      userId,
      teamId,
      runtimeId,
      agentRuntime: 'claude-code',
      metadata: { source: 'app' },
    } as never)
    await agentTriggers().insertOne({
      _id: trigger,
      userId,
      teamId,
      name: 'Daily',
      triggerType: 'cron',
      messageTemplate: 'Save the report',
      targetSessionId: sessionId,
      enabled: true,
    } as never)
  })

  test('without a permission the run is refused, and with it only that folder passes', async () => {
    const run = automationRun(turn(), false)

    expect(await run?.decide(inside)).toContain('not allowed')
    expect((await allow(folder)).status).toBe(200)
    expect(await run?.decide(inside)).toBe(true)
    expect(await run?.decide(write('/Users/ana/Other/may.md'))).toContain('/Users/ana/Other/may.md')
    expect(await run?.decide(write())).toContain('did not say where')
    expect(await run?.decide(write('/Users/ana/Reports/CLAUDE.md'))).toContain(
      'instructions a Bot follows',
    )
    expect(await run?.decide({ ...inside, name: 'Read', kind: 'read' })).toContain('not allowed')
    expect(await run?.decide({ ...inside, name: 'Bash', kind: 'execute' })).toBeUndefined()
  })

  test('taking it back stops the next action of the same run', async () => {
    await allow(folder)
    const run = automationRun(turn(), false)

    expect(await run?.decide(inside)).toBe(true)
    const [permission] = (await list()).permissions
    const gone = await app().request(`/${triggerId}/${permission!.id}`, { method: 'DELETE' })

    expect(((await gone.json()) as Listed).permissions).toEqual([])
    expect(await run?.decide(inside)).toContain('not allowed')
  })

  test('other instructions ask again, another name or time does not', async () => {
    await allow(folder)
    const run = automationRun(turn(), false)

    await agentTriggers().updateOne({ _id: trigger }, { $set: { name: 'New', configRevision: 9 } })
    expect(await run?.decide(inside)).toBe(true)
    await agentTriggers().updateOne({ _id: trigger }, { $set: { messageTemplate: 'Do more' } })
    expect(await run?.decide(inside)).toContain('not allowed')
    expect((await list()).permissions[0]?.current).toBe(false)
    await allow(folder)
    expect(await run?.decide(inside)).toBe(true)
    expect((await list()).permissions).toHaveLength(1)
  })

  test('nothing said during the run, by anyone, keeps the permission', async () => {
    await allow(folder)
    const run = automationRun(turn(), false)

    run?.join()
    expect(await run?.decide(inside)).toBeUndefined()
    expect(automationRun(turn(), true)).toBeUndefined()
  })

  test('another turn, person, engine, computer or automation never uses it', async () => {
    await allow(folder)
    expect(automationRun(turn({ automationId: undefined }), false)).toBeUndefined()
    expect(automationRun(turn({ actorUserId: otherId }), false)).toBeUndefined()
    expect(
      automationRun(turn({ endpoint: { runtimeId, provider: 'codex' } }), false),
    ).toBeUndefined()
    for (const other of [
      { sessionId: 'another' },
      { endpoint: { runtimeId: 'elsewhere', provider: 'claude-code' } },
      { automationId: new ObjectId().toHexString() },
    ])
      expect(await automationRun(turn(other), false)?.decide(inside)).toBeUndefined()
  })

  test.each([
    ['who left the team', () => team([otherId])],
    [
      'a webhook',
      () => agentTriggers().updateOne({ teamId }, { $set: { triggerType: 'webhook' } }),
    ],
    ['another owner', () => agentTriggers().updateOne({ teamId }, { $set: { userId: otherId } })],
    [
      'an archived conversation',
      () => agentConversations().updateOne({ sessionId }, { $set: { archivedAt: new Date() } }),
    ],
    ['a removed automation', () => agentTriggers().deleteOne({ _id: trigger })],
  ])('%s ends it', async (_name, change) => {
    await allow(folder)
    await (change as () => Promise<unknown>)()
    expect(await automationRun(turn(), false)?.decide(inside)).toBeUndefined()
  })

  test('only the owner, signed in to the app, sees and allows', async () => {
    for (const as of [
      { user: otherId },
      { vars: { agentRun: true } },
      { vars: { conversationAgent: {} } },
      { vars: { cliToken: { kind: 'user' } } },
      { vars: { sessionId: undefined } },
    ]) {
      expect((await allow(folder, as)).status).toBe(404)
      expect((await app(as).request(`/${triggerId}`)).status).toBe(404)
    }
    expect((await list()).permissions).toEqual([])
  })

  test('a Bot that does not ask before each action says so and takes none', async () => {
    await agentConversations().updateOne({ sessionId }, { $set: { agentRuntime: 'codex' } })
    expect((await list()).state).toBe('not_applied')
    expect((await allow(folder)).status).toBe(409)
    await agentConversations().updateOne(
      { sessionId },
      { $set: { agentRuntime: 'claude-code' }, $unset: { runtimeId: '' } },
    )
    expect((await list()).state).toBe('not_started')
  })

  test('refuses a target that is not one folder, extra fields and more than the limit', async () => {
    expect((await allow({ kind: 'save_folder', target: '/Users/ana' })).status).toBe(400)
    expect((await allow({ ...folder, userId: otherId })).status).toBe(400)
    for (let i = 0; i < MAX_PERMISSIONS; i++)
      expect((await allow({ ...folder, target: `/Users/ana/R${String(i)}` })).status).toBe(200)
    expect((await allow({ ...folder, target: '/Users/ana/more' })).status).toBe(409)
    expect((await allow({ ...folder, target: '/Users/ana/R0' })).status).toBe(200)
  })

  test('a rehearsal offers only the folder of the call, until someone speaks in it', async () => {
    const run = automationRun(turn({ rehearsal: basisNow() }), false)
    const offered = { triggerId, ...folder, basis: basisNow() }

    expect(run?.offer(inside)).toEqual(offered as never)
    expect(run?.offer(write('/Users/ana/.ssh/config'))).toBeUndefined()
    expect(run?.offer(write())).toBeUndefined()
    expect(run?.askOnly().rehearsal).toBe(true)
    expect(run?.askOnly().offer(inside)).toBeUndefined()
    expect(automationRun(turn(), false)?.offer(inside)).toBeUndefined()
    // What the card offers is what the owner's list then takes, and the same run goes on alone.
    expect(typeof (await run?.decide(inside))).toBe('string')
    expect((await allow(folder)).status).toBe(200)
    expect(await run?.decide(inside)).toBe(true)
    run?.join()
    expect(run?.offer(inside)).toBeUndefined()
  })

  test('what a rehearsal offers is refused once the automation is not what was rehearsed', async () => {
    const card = async () => {
      const { triggerId: _automation, ...offer } = automationRun(
        turn({ rehearsal: basisNow() }),
        false,
      )!.offer(inside)!

      return allow(offer)
    }

    await agentTriggers().updateOne({ _id: trigger }, { $set: { name: 'Weekly' } })
    expect((await card()).status).toBe(200)
    await automationPermissions().deleteMany({ teamId })
    await agentTriggers().updateOne({ _id: trigger }, { $set: { messageTemplate: 'Another' } })
    const refused = await card()

    expect(refused.status).toBe(412)
    expect(await refused.json()).toEqual({ code: 'automation_changed' })
    expect(await automationPermissions().countDocuments({ teamId })).toBe(0)
    // Chosen in the editor, for the automation as it is now.
    expect((await allow(folder)).status).toBe(200)
  })

  test('a rehearsal is one run per press, started only by the owner', async () => {
    const fired: unknown[] = []
    const fire: As['fire'] = (_trigger, _payload, options) => {
      fired.push(options)

      return Promise.resolve({ sessionId, run: Promise.resolve() })
    }
    const start = (requestId: string, as: As = {}) =>
      app({ fire, ...as }).request(`/${triggerId}/rehearse`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ requestId }),
      })

    expect(await (await start('press-0001')).json()).toEqual({ sessionId })
    expect((await start('press-0001')).status).toBe(200)
    expect(fired).toEqual([{ runKind: 'manual', fireId: 'press-0001', rehearsal: basisNow() }])
    expect((await start('press-0002', { user: otherId })).status).toBe(404)
    expect((await start('press-0003', { vars: { cliToken: { kind: 'agent' } } })).status).toBe(404)
    expect((await start('no')).status).toBe(400)

    // Refused before it started: the same press may be tried again.
    const refused: As['fire'] = () => Promise.reject(new AppError(409, 'busy', 'busy'))

    expect((await start('press-0004', { fire: refused })).status).toBe(409)
    expect((await start('press-0004')).status).toBe(200)
    await agentConversations().updateOne({ sessionId }, { $set: { agentRuntime: 'codex' } })
    expect((await start('press-0005')).status).toBe(409)
    expect(fired).toHaveLength(2)
  })

  test('goes with the automation, the team and the account', async () => {
    for (const erase of [
      () => removeAutomationPermissions(triggerId),
      () => AUTOMATION_PERMISSIONS_TEAM_DATA.eraseTeam?.(teamId),
      () => AUTOMATION_PERMISSIONS_TEAM_DATA.eraseAccount?.(userId),
    ]) {
      await allow(folder)
      expect(await automationPermissions().countDocuments({ teamId })).toBe(1)
      await erase()
      expect(await automationPermissions().countDocuments({ teamId })).toBe(0)
    }
  })
})

test('only a run the owner started, marked by the server, is a rehearsal', () => {
  const fire = {
    source: 'agent.resource',
    manualFire: true,
    rehearsal: 'basis',
    metadata: { sender: { id: `trigger:${triggerId}` } },
  }
  const of = (...messages: object[]) => rehearsalOf(messages as never)

  expect(of(fire)).toBe('basis')
  expect(of({ ...fire, rehearsal: undefined })).toBeUndefined()
  expect(of({ ...fire, manualFire: undefined, scheduledTriggerId: triggerId })).toBeUndefined()
  expect(of({ ...fire, source: 'app' })).toBeUndefined()
  expect(of(fire, fire)).toBeUndefined()
})

test('the automation of a turn comes only from what the server queued', () => {
  const fire = {
    source: 'agent.resource',
    scheduledTriggerId: triggerId,
    metadata: { sender: { id: `trigger:${triggerId}` } },
  }
  const of = (...messages: object[]) => automationOf(messages as never)

  expect(of(fire)).toBe(triggerId)
  expect(of({ ...fire, scheduledTriggerId: undefined, manualFire: true })).toBe(triggerId)
  expect(of({ ...fire, scheduledTriggerId: undefined })).toBeUndefined()
  expect(of({ ...fire, source: 'app' })).toBeUndefined()
  expect(of({ ...fire, heldMessage: true })).toBeUndefined()
  expect(of(fire, fire)).toBeUndefined()
  expect(of()).toBeUndefined()
})

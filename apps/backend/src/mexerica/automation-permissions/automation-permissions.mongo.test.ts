// Automation permissions against a real MongoDB: who allows, what a run may do, and what ends it.
// Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { deliverToTargetSession } from '@/lib/agent/trigger-executor'
import { drainPendingUserMessages } from '@/lib/agent/pending-messages'
import { turnRunner } from '@/lib/agent/turn-runner'
import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import {
  AUTOMATION_LEFT_OUT_TEAM_DATA,
  AUTOMATION_PERMISSIONS_TEAM_DATA,
} from '@/mexerica/team-data/automation-permissions-data'

import { AGENT_CAPABILITIES } from '../../../../../packages/agent-capabilities/src/agent-capabilities.ts'

import { automationOf, automationRun, rehearsalOf } from './decide'
import { leftOutRuns } from './left-out'
import { createAutomationPermissionRoutes } from './routes'
import { instructionsDigest, MAX_PERMISSIONS, permissionBasis } from './rule'
import {
  automationPermissions,
  removeAutomationPermissions,
  setupAutomationPermissionIndexes,
} from './store'

import type {
  CapabilityRow,
  Support,
} from '../../../../../packages/agent-capabilities/src/agent-capabilities.ts'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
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
  automationInstructions: instructionsDigest('Save the report'),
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
const refused = { alwaysAsks: false, unanswered: false }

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

type Listed = {
  state: string
  permissions: { id: string; target: string; current: boolean }[]
  leftOut: { id: string; steps: object[] }[]
}

const list = async () => (await (await app().request(`/${triggerId}`)).json()) as Listed

/** A scheduled fire that finds its conversation busy: what really waits in the queue. */
async function queuedFire() {
  const [automation, conversation] = await Promise.all([
    agentTriggers().findOne({ _id: trigger }),
    agentConversations().findOne({ sessionId }),
  ])
  const release = await turnRunner.claimAgentRunForSession(userId, sessionId)

  await deliverToTargetSession(automation!, conversation!, automation!.messageTemplate, {
    trigger: { id: triggerId, kind: 'scheduled' } as never,
    outside: [],
    fireId: new ObjectId().toHexString(),
  })
  const queued = await drainPendingUserMessages(userId, sessionId)

  release?.()

  return queued
}

/** The run of what waited, on a computer's own Claude Code or on one that names its AI. */
const runOf = (queued: Awaited<ReturnType<typeof queuedFire>>, provider?: string) =>
  automationRun(
    turn({
      automationId: automationOf(queued),
      automationInstructions: queued[0]?.automationInstructions,
      endpoint: { runtimeId, ...(provider ? { provider } : {}) },
    }),
    false,
  )

const instructions = (messageTemplate: string) =>
  agentTriggers().updateOne({ _id: trigger }, { $set: { messageTemplate } })

describe.skipIf(!process.env.TEST_MONGODB_URI)('automation permissions', () => {
  beforeAll(async () => {
    await connectDb()
    await setupAutomationPermissionIndexes()
  })
  const clear = async () => {
    await automationPermissions().deleteMany({ teamId })
    await leftOutRuns().deleteMany({ teamId })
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

  test("Claude Code on the person's own computer follows the list", async () => {
    await allow(folder)
    // As the server builds it for a computer's own Claude Code: with no `provider`.
    const run = automationRun(turn({ endpoint: { runtimeId } }), false)

    expect(run).toBeDefined()
    expect(await run?.decide(inside)).toBe(true)
    expect(await run?.decide(write('/Users/ana/Other/may.md'))).toContain('not allowed')
  })

  for (const provider of [undefined, 'claude-code']) {
    const on = provider ?? "the computer's own"

    test(`a queued run never takes what was allowed to newer instructions (${on})`, async () => {
      const queued = await queuedFire()

      expect(queued).toHaveLength(1)
      await instructions('Delete old reports')
      expect((await allow(folder)).status).toBe(200)

      expect(await runOf(queued, provider)?.decide(inside)).toContain('not allowed')
      // The next fire carries the instructions the owner allowed.
      expect(await runOf(await queuedFire(), provider)?.decide(inside)).toBe(true)
    })

    test(`what is revoked while a run waits does not reach it (${on})`, async () => {
      expect((await allow(folder)).status).toBe(200)
      const queued = await queuedFire()
      const [permission] = (await list()).permissions

      expect(await runOf(queued, provider)?.decide(inside)).toBe(true)
      await app().request(`/${triggerId}/${permission!.id}`, { method: 'DELETE' })
      expect(await runOf(queued, provider)?.decide(inside)).toContain('not allowed')
    })
  }

  test('a run that cannot tell which instructions it carries is refused', async () => {
    await allow(folder)
    const run = automationRun(turn({ automationInstructions: undefined }), false)

    expect(await run?.decide(inside)).toContain('not allowed')
  })

  test('the server log never has the real path of a file outside the allowed folder', async () => {
    await allow(folder)
    const logged: string[] = []
    const spies = (['log', 'info', 'warn', 'error'] as const).map((level) =>
      spyOn(console, level).mockImplementation((...line) => {
        logged.push(line.join(' '))
      }),
    )
    const told: string[] = []

    try {
      // A shortcut inside the allowed folder that leads to a private file.
      await handleOpenAbPermissionRequest(
        {
          userId,
          conversationId: sessionId,
          request: {
            sessionId,
            toolCall: write('/Users/ana/Private/diary.md'),
            options: [{ optionId: 'r', kind: 'reject_once', name: 'Reject' }],
          } as never,
          run: { deadlineAt: Date.now() + 60_000, trace: { route: 'agent.resource' } } as never,
          automation: runOf(await queuedFire()),
          emit: () => {},
          handleTool: (update) => told.push(update.contentText ?? ''),
        },
        {
          getSessionBypass: () => Promise.resolve(false),
          registerWait: () => Promise.reject(new Error('nobody to ask')),
          awaitDecision: () => Promise.reject(new Error('nobody to ask')),
          inOwnerBotChat: () => Promise.resolve(false),
        } as never,
      )
    } finally {
      for (const spy of spies) spy.mockRestore()
    }

    expect(told.join()).toContain('/Users/ana/Private/diary.md')
    expect(logged.join()).toContain('agent.openab_permission.denied')
    expect(logged.join()).toContain('automation_not_allowed')
    expect(logged.join()).not.toContain('Private')
  })

  test('each AI follows the list only as its cell says', async () => {
    await allow(folder)
    const table = AGENT_CAPABILITIES as unknown as Record<string, CapabilityRow>
    const follows = async (provider: string) => {
      const run = automationRun(turn({ endpoint: { runtimeId, provider } }), false)

      await agentConversations().updateOne(
        { sessionId },
        { $set: { agentRuntime: provider as OpenAbProvider } },
      )

      return {
        provider,
        runs: run !== undefined,
        allows: (await run?.decide(inside)) === true,
        state: (await list()).state,
      }
    }
    const expected = (provider: string, support: Support) => ({
      provider,
      runs: support !== 'none',
      allows: support === 'mexerica',
      state: support === 'mexerica' ? 'ready' : 'not_applied',
    })

    for (const [provider, row] of Object.entries(table)) {
      const before = row.automationPermissions

      expect(await follows(provider)).toEqual(expected(provider, before))
      try {
        for (const support of ['none', 'partial', 'mexerica'] as const) {
          row.automationPermissions = support
          expect(await follows(provider)).toEqual(expected(provider, support))
        }
      } finally {
        row.automationPermissions = before
      }
    }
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
    expect(await run?.decide(inside)).toContain('not allowed')
    const next = turn({ automationInstructions: instructionsDigest('Do more') })

    expect(await automationRun(next, false)?.decide(inside)).toBe(true)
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

  test('what a run left out names only a folder or a site, and says when it is allowed', async () => {
    const run = automationRun(turn(), false)
    const command = { ...inside, name: 'Bash', kind: 'execute', rawInput: { command: 'secret' } }

    await run?.leftOut(inside, refused)
    await run?.leftOut(write('/Users/ana/Reports/june.md'), refused)
    await run?.leftOut(write('/Users/ana/.ssh/config'), refused)
    await run?.askOnly().leftOut(command, { alwaysAsks: true, unanswered: false })
    await automationRun(turn(), false)?.leftOut(inside, { alwaysAsks: false, unanswered: true })
    const [latest, first] = (await list()).leftOut

    expect(latest?.steps).toEqual([{ ...folder, unanswered: true, allowed: false }])
    // Two files of one folder are one step to allow, and nothing says which file or command it was.
    expect(first?.steps).toEqual([
      { ...folder, allowed: false },
      { kind: 'save_folder', allowed: false },
      { allowed: false },
    ])
    const stored = JSON.stringify(await leftOutRuns().find({ teamId }).toArray())

    for (const text of ['secret', '.ssh', 'june']) expect(stored).not.toContain(text)
    expect((await allow(folder)).status).toBe(200)
    expect((await list()).leftOut[1]?.steps[0]).toEqual({ ...folder, allowed: true })
    // Allowed for other instructions is not allowed now.
    await agentTriggers().updateOne({ teamId }, { $set: { messageTemplate: 'Another job' } })
    expect((await list()).leftOut[1]?.steps[0]).toEqual({ ...folder, allowed: false })
  })

  test.each(['pi', 'opencode'])('on %s it lists only another channel', async (provider) => {
    const post = { toolCallId: 'p', title: 'mcp__nuphos-tools__channel_post' }
    const skipped = { alwaysAsks: true, unanswered: false }
    const run = automationRun(turn({ endpoint: { runtimeId, provider } }), false)

    await agentConversations().updateOne({ sessionId }, { $set: { agentRuntime: provider } })
    expect(await run?.decide(inside)).toBeUndefined()
    await run?.leftOut(inside, refused)
    expect((await list()).leftOut).toEqual([])
    await run?.leftOut(post, { ...skipped, otherChannel: 'post' })
    await run?.askOnly().leftOut(post, { ...skipped, otherChannel: 'use' })
    const { state, leftOut } = await list()

    expect(state).toBe('not_applied')
    expect(leftOut[0]?.steps).toEqual([
      { otherChannel: 'post', allowed: false },
      { otherChannel: 'use', allowed: false },
    ])
  })

  test('on Pi it lists a command and a file, which Full Access lets', async () => {
    const run = automationRun(turn({ endpoint: { runtimeId, provider: 'pi' } }), false)

    await run?.leftOut(
      { toolCallId: 'c', title: 'ls', kind: 'execute' },
      { ...refused, ownWork: 'command' },
    )
    await run?.leftOut(inside, { ...refused, ownWork: 'file' })
    expect((await list()).leftOut[0]?.steps).toEqual([
      { ownWork: 'command', allowed: false },
      { ownWork: 'file', allowed: false },
    ])
  })

  test('a step skipped after words of others is listed with nothing to allow for good', async () => {
    const refused = { alwaysAsks: false, unanswered: false }

    await automationRun(turn(), false)?.askOnly().leftOut(inside, refused)
    expect((await list()).leftOut[0]?.steps).toEqual([{ kind: 'save_folder', allowed: false }])
    await leftOutRuns().deleteMany({ teamId })
    const run = automationRun(turn(), false)

    run?.join()
    await run?.leftOut(inside, refused)
    expect((await list()).leftOut[0]?.steps).toEqual([{ kind: 'save_folder', allowed: false }])
  })

  test('keeps ten steps of a run, the five latest runs, and none of a deleted automation', async () => {
    const run = automationRun(turn(), false)

    for (let i = 0; i < 12; i++) await run?.leftOut(write(`/Users/ana/R${String(i)}/a.md`), refused)
    expect((await list()).leftOut[0]?.steps).toHaveLength(10)
    for (let i = 0; i < 6; i++) await automationRun(turn(), false)?.leftOut(inside, refused)
    expect((await list()).leftOut).toHaveLength(5)
    await leftOutRuns().deleteMany({ teamId })
    await agentTriggers().deleteMany({ teamId })
    await run?.leftOut(inside, refused)
    expect(await leftOutRuns().countDocuments({ teamId })).toBe(0)
  })

  test('goes with the automation, the team and the account', async () => {
    for (const erase of [
      () => removeAutomationPermissions(triggerId),
      () =>
        Promise.all([
          AUTOMATION_PERMISSIONS_TEAM_DATA.eraseTeam?.(teamId),
          AUTOMATION_LEFT_OUT_TEAM_DATA.eraseTeam?.(teamId),
        ]),
      () =>
        Promise.all([
          AUTOMATION_PERMISSIONS_TEAM_DATA.eraseAccount?.(userId),
          AUTOMATION_LEFT_OUT_TEAM_DATA.eraseAccount?.(userId),
        ]),
    ]) {
      await allow(folder)
      await automationRun(turn(), false)?.leftOut(inside, refused)
      expect(await automationPermissions().countDocuments({ teamId })).toBe(1)
      expect(await leftOutRuns().countDocuments({ teamId })).toBe(1)
      await erase()
      expect(await automationPermissions().countDocuments({ teamId })).toBe(0)
      expect(await leftOutRuns().countDocuments({ teamId })).toBe(0)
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

/* eslint-disable max-lines -- one scenario per behaviour */
// Plugin tools and effect approvals: discovery by explicit Bot grant, bound single-use approvals. Needs TEST_MONGODB_URI.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { ACTIVITY_COLLECTION, pluginActivity } from './activity'
import { argsHash, createApprovals } from './approvals'
import { createLifecycle } from './lifecycle'
import { FIXTURE_ID, fixtureManifest } from './lifecycle.fixture'
import { declarationFingerprint, decide } from './policy'
import { ResourceTable } from './resources'
import { COLLECTION, pluginStore } from './store'
import { createPlatformTools, exposedName } from './tools'
import { WORK_COLLECTION } from './work'

import type { PluginModule } from './lifecycle'
import type { InstanceKey } from './store'
import type { PlatformToolsDeps } from './tools'

const run = new ObjectId().toHexString()
const teams: string[] = []
let n = 0
const T = (name: string) => `${FIXTURE_ID}.${name}`
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: ['q'],
  additionalProperties: false,
})
const manifest = fixtureManifest({
  tools: [
    {
      name: T('lookup'),
      description: 'Look up a note.',
      effect: 'read',
      input: object({ q: { type: 'string' } }),
    },
    {
      name: T('write'),
      description: 'Write a note.',
      effect: 'create',
      input: object({ q: { type: 'string' } }),
    },
    {
      name: T('mystery'),
      description: 'Does something.',
      effect: 'unknown',
      input: object({ q: { type: 'string' } }),
    },
  ],
  permissions: ['lookup', 'write', 'mystery'].map((name) => ({
    operation:
      name === 'lookup'
        ? ('read' as const)
        : name === 'write'
          ? ('create' as const)
          : ('send' as const),
    resource: T(name),
    scopes: ['team', 'user', 'bot'] as ('team' | 'user' | 'bot')[],
    purpose: 'Use the tool for the Bot.',
  })),
})
const consent = { by: 'owner-1' }
const op = (key: InstanceKey) => ({
  key,
  operationId: 'op',
  actor: 'owner-1',
  ownerUserId: 'user-1',
})
const lifecycle = (activate: PluginModule['activate'] = () => {}) =>
  createLifecycle({
    store: pluginStore,
    resources: new ResourceTable(),
    manifest: () => manifest,
    module: () => ({ activate }),
    activity: pluginActivity,
  })

async function setup(options: { granted?: boolean; activate?: PluginModule['activate'] } = {}) {
  const teamId = `team-${run}-${n++}`
  const at = (subjectKind: InstanceKey['subjectKind'], subjectId: string): InstanceKey => ({
    teamId,
    pluginId: FIXTURE_ID,
    instanceId: 'main',
    subjectKind,
    subjectId,
  })
  const lc = lifecycle(options.activate)
  const subjects = [
    at('team', teamId),
    at('user', 'user-1'),
    ...(options.granted === false ? [] : [at('bot', 'bot-1')]),
  ]

  for (const key of subjects) {
    await lc.install(op(key))
    await lc.activate(op(key), consent)
  }
  teams.push(teamId)
  const stats = { invoked: [] as unknown[], asked: 0, answer: true, beforeAnswer: async () => {} }
  const clock = { at: Date.now() }
  const approvals = createApprovals(() => clock.at)
  const policy = { store: pluginStore, manifests: () => manifest, serverAllows: () => true }
  const deps: PlatformToolsDeps = {
    manifests: () => [manifest],
    instances: (id) => pluginStore.forTeam(id),
    decide: (auth, req) => decide(policy, auth, req),
    approvals,
    ask: async () => {
      stats.asked++
      await stats.beforeAnswer()

      return stats.answer
    },
    invoke: async (_p, _i, _t, tool, input) => {
      stats.invoked.push({ tool, input })

      return { ok: true }
    },
  }
  const auth = { teamId, userId: 'user-1', botId: 'bot-1' }

  return { teamId, lc, at, stats, clock, approvals, deps, auth, tools: createPlatformTools(deps) }
}

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  await connectDb()
})
afterAll(async () => {
  for (const name of [COLLECTION, WORK_COLLECTION, ACTIVITY_COLLECTION])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: teams } })
  await closeDb()
})

describe('discovery', () => {
  test('a Bot without an explicit grant neither finds nor calls a tool; a granted one gets qualified names', async () => {
    const none = await setup({ granted: false })

    expect(await none.tools.discover(none.auth)).toEqual([])
    expect(await none.tools.call(none.auth, exposedName(T('lookup')), { q: 'a' })).toMatchObject({
      ok: false,
    })
    expect(none.stats.invoked).toEqual([])
    const some = await setup()

    expect(
      (await some.tools.discover(some.auth)).map((o) => o.name).sort((a, b) => a.localeCompare(b)),
    ).toEqual(
      ['lookup', 'mystery', 'write']
        .map((x) => exposedName(T(x)))
        .sort((a, b) => a.localeCompare(b)),
    )
    expect(await some.tools.discover({ ...some.auth, botId: 'bot-2' })).toEqual([])
    expect(await some.tools.discover({ teamId: some.teamId, userId: 'user-1' })).toEqual([])
  })

  test('an inactive plugin is not offered', async () => {
    const s = await setup()

    await s.lc.deactivate(op(s.at('team', s.teamId)))
    expect(await s.tools.discover(s.auth)).toEqual([])
  })
})

describe('calls', () => {
  test('a read runs without a card and its output is marked untrusted', async () => {
    const s = await setup()
    const result = await s.tools.call(s.auth, exposedName(T('lookup')), { q: 'a' })

    expect(result).toMatchObject({ ok: true, data: { untrustedExternalData: { ok: true } } })
    expect(s.stats.asked).toBe(0)
  })

  test('an effect and an unknown effect ask first; a no runs nothing', async () => {
    const s = await setup()

    for (const tool of ['write', 'mystery']) {
      expect(await s.tools.call(s.auth, exposedName(T(tool)), { q: 'a' })).toMatchObject({
        ok: true,
      })
    }
    expect(s.stats.asked).toBe(2)
    expect(s.stats.invoked).toHaveLength(2)
    s.stats.answer = false
    expect(await s.tools.call(s.auth, exposedName(T('write')), { q: 'b' })).toEqual({
      ok: false,
      reason: 'approval_missing',
    })
    expect(s.stats.invoked).toHaveLength(2)
  })

  test('input is bounded and checked against the declared shape', async () => {
    const s = await setup()
    const name = exposedName(T('lookup'))

    for (const input of [{}, { q: 'a', extra: 1 }, { q: 'x'.repeat(20_000) }, 'text', [1]])
      expect(await s.tools.call(s.auth, name, input)).toEqual({
        ok: false,
        reason: 'invalid_input',
      })
    expect(s.stats.invoked).toEqual([])
  })

  test('oversized output is refused and a write is reported as uncertain', async () => {
    const s = await setup()

    s.deps.invoke = async () => 'y'.repeat(40_000)
    expect(
      await createPlatformTools(s.deps).call(s.auth, exposedName(T('lookup')), { q: 'a' }),
    ).toEqual({ ok: false, reason: 'too_large' })
    expect(
      await createPlatformTools(s.deps).call(s.auth, exposedName(T('write')), { q: 'a' }),
    ).toEqual({ ok: false, reason: 'uncertain_effect' })
  })

  test('revoking the Bot between approval and dispatch stops the call', async () => {
    const s = await setup()

    s.stats.beforeAnswer = async () => {
      await s.lc.revoke(op(s.at('bot', 'bot-1')))
    }
    expect(await s.tools.call(s.auth, exposedName(T('write')), { q: 'a' })).toEqual({
      ok: false,
      reason: 'not_authorized',
    })
    expect(s.stats.invoked).toEqual([])
  })

  test('revoking the Bot while the tool runs keeps the result from being delivered', async () => {
    const s = await setup()
    const invoke = async () => {
      await s.lc.revoke(op(s.at('bot', 'bot-1')))

      return { secret: 'late' }
    }

    expect(
      await createPlatformTools({ ...s.deps, invoke }).call(s.auth, exposedName(T('lookup')), {
        q: 'a',
      }),
    ).toEqual({ ok: false, reason: 'not_authorized' })
  })

  test('switching off during an effect reports uncertainty and discards the late data', async () => {
    const entered = Promise.withResolvers<void>()
    const response = Promise.withResolvers<unknown>()
    const s = await setup({
      activate(host) {
        host.handler(`tool:${T('write')}`, async () => {
          entered.resolve()

          return response.promise
        })
      },
    })
    const key = s.at('team', s.teamId)
    const call = createPlatformTools({
      ...s.deps,
      invoke: (_p, _i, _t, tool, input) => s.lc.invoke(key, `tool:${tool}`, input),
    }).call(s.auth, exposedName(T('write')), { q: 'a' })

    await entered.promise
    await s.lc.deactivate(op(key))
    expect(await call).toEqual({ ok: false, reason: 'uncertain_effect' })
    response.resolve({ secret: 'late' })
  })

  test('revoking the Bot while a write runs reports it as uncertain', async () => {
    const s = await setup()
    const invoke = async () => {
      await s.lc.revoke(op(s.at('bot', 'bot-1')))

      return { secret: 'late' }
    }

    expect(
      await createPlatformTools({ ...s.deps, invoke }).call(s.auth, exposedName(T('write')), {
        q: 'a',
      }),
    ).toEqual({ ok: false, reason: 'uncertain_effect' })
  })

  test('the activity log keeps no arguments or content', async () => {
    const s = await setup()
    const marker = `SYNTHETIC-ARGUMENT-${run}`

    await s.tools.call(s.auth, exposedName(T('write')), { q: marker })
    const rows = await db()
      .collection(ACTIVITY_COLLECTION)
      .find({ teamId: s.teamId, operation: { $in: ['tool', 'approval'] } })
      .toArray()

    expect(rows.length).toBeGreaterThanOrEqual(3)
    expect(JSON.stringify(rows)).not.toContain(marker)
  })
})

describe('approvals', () => {
  const binding = (s: Awaited<ReturnType<typeof setup>>, over = {}) => ({
    teamId: s.teamId,
    holderId: 'user-1',
    pluginId: FIXTURE_ID,
    instanceId: 'main',
    botId: 'bot-1',
    accountId: 'none',
    tool: T('write'),
    argsHash: argsHash({ q: 'a' }),
    declaration: declarationFingerprint(manifest),
    ...over,
  })

  test('is used once, and only by the exact call it was given for', async () => {
    const s = await setup()

    await s.approvals.grant(binding(s))
    for (const other of [
      { botId: 'bot-2' },
      { holderId: 'user-2' },
      { argsHash: argsHash({ q: 'edited' }) },
      { declaration: 'edited-declaration' },
      { tool: T('mystery') },
      { accountId: 'other' },
      { instanceId: 'second' },
    ])
      expect(await s.approvals.consume(binding(s, other))).toBe(false)
    expect(await s.approvals.consume(binding(s))).toBe(true)
    expect(await s.approvals.consume(binding(s))).toBe(false)
  })

  test('an expired approval does nothing, and a granted one lets the call skip the card once', async () => {
    const s = await setup()

    await s.approvals.grant(binding(s), 1000)
    s.clock.at += 2000
    expect(await s.approvals.consume(binding(s))).toBe(false)
    await s.approvals.grant(binding(s))
    expect(await s.tools.call(s.auth, exposedName(T('write')), { q: 'a' })).toMatchObject({
      ok: true,
    })
    expect(s.stats.asked).toBe(0)
    await s.tools.call(s.auth, exposedName(T('write')), { q: 'a' })
    expect(s.stats.asked).toBe(1)
  })

  test('an edit or switch-off of the instance drops the waiting approvals', async () => {
    const s = await setup()

    await s.approvals.grant(binding(s))
    expect(
      await s.approvals.invalidateInstance({
        teamId: s.teamId,
        pluginId: FIXTURE_ID,
        instanceId: 'main',
      }),
    ).toBe(1)
    expect(await s.approvals.consume(binding(s))).toBe(false)
  })
})

import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { localRuntimeStatusSchema } from '@/lib/agent/devices/local-runtime/protocol'
import { registerRuntimeQuotaRoutes } from '@/routes/teams/runtime-quota'

import { listRuntimeQuotas } from './runtime-catalog'
import { fetchRuntimeQuota } from './runtime-quota'
import { withBoxCredit } from './runtime-quota-credit'
import {
  OPENROUTER_READING_MAX_AGE_MS,
  openRouterReadings,
  openRouterSourceQuota,
} from './runtime-quota-openrouter-source'
import { usedUp } from './runtime-quota-shape'

import type { RuntimeInstance } from './runtime-instances'
import type { OpenRouterSourceDeps } from './runtime-quota-openrouter-source'
import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { TeamAuthVariables } from '@/middleware/auth'

const now = Date.parse('2026-12-15T14:30:00.000Z')
const fetchedAt = '2026-12-15T14:29:00.000Z'
const added = '0f0e0d0c-0b0a-4908-8706-050403020100'
const profile = 'engine-01234567-89ab-cdef-0123-456789abcdef'
const data = {
  limit: 100,
  limit_remaining: 74.5,
  limit_reset: 'monthly' as const,
  free_model_daily_requests: { limit: 50, used: 12, remaining: 38 },
}

function agent(
  id: string,
  provider: RuntimeInstance['provider'],
  local: Partial<NonNullable<RuntimeInstance['local']>> = {},
): RuntimeInstance {
  return {
    id,
    provider,
    label: id,
    status: 'active',
    kind: 'local',
    createdAt: fetchedAt,
    local: {
      ownerUserId: 'u1',
      deviceId: 'd1',
      deviceLabel: 'Mac',
      online: true,
      signedIn: true,
      ...local,
    },
  }
}

const own = agent('local_u1_d1_opencode', 'opencode')
const ownAdded = agent(`local_u1_d1_opencode_${added}`, 'opencode', { instanceId: added })
const engine = agent(`local_u1_d1_mexerica-engine_${profile}`, 'mexerica-engine', {
  instanceId: profile,
})

function status(readings: unknown[]): LocalRuntimeStatus {
  return localRuntimeStatusSchema.parse({
    agents: {},
    openRouterQuota: { version: 1, readings },
  })
}

function deps(byDevice: Record<string, LocalRuntimeStatus | undefined>) {
  const asked: string[] = []
  const value: OpenRouterSourceDeps = {
    now: () => now,
    getPresence: (userId, deviceId) => {
      asked.push(`${userId}/${deviceId}`)
      const reported = byDevice[`${userId}/${deviceId}`]

      return Promise.resolve(reported ? { conn: 'c', seenAt: now, status: reported } : null)
    },
  }

  return { value, asked }
}

const readingOf = (provider: string, instanceId?: string, extra: object = {}) => ({
  provider,
  ...(instanceId ? { instanceId } : {}),
  fetchedAt,
  data,
  ...extra,
})

test('the owner gets each of their agents’ readings, asking each computer once', async () => {
  const { value, asked } = deps({
    'u1/d1': status([
      readingOf('opencode'),
      readingOf('opencode', added, { data: undefined, error: 'unauthorized' }),
      readingOf('mexerica-engine', profile),
    ]),
  })
  const readings = await openRouterReadings('u1', [own, ownAdded, engine], value)

  expect(asked).toEqual(['u1/d1'])
  expect(readings.get(own.id)).toEqual({ fetchedAt: '2026-12-15T14:29:00.000Z', data })
  expect(readings.get(ownAdded.id)).toEqual({
    fetchedAt: '2026-12-15T14:29:00.000Z',
    error: 'unauthorized',
  })
  expect(readings.get(engine.id)?.data).toEqual(data)
})

test('nobody else sees the reading: teammates, shared computers, Boxes, other providers', async () => {
  const { value, asked } = deps({ 'u1/d1': status([readingOf('opencode')]) })
  const teammate = await openRouterReadings('u2', [own], value)
  const shared = await openRouterReadings(
    'u1',
    [agent(own.id, 'opencode', { shared: { level: 'full' } })],
    value,
  )
  const box = await openRouterReadings(
    'u1',
    [agent(own.id, 'opencode', { box: { provider: 'hetzner' } as never })],
    value,
  )
  const handedOver = await openRouterReadings(
    'u1',
    [agent('local_u9_d1_opencode', 'opencode')],
    value,
  )
  const otherDevice = await openRouterReadings(
    'u1',
    [agent(own.id, 'opencode', { deviceId: 'd2' })],
    value,
  )
  const claude = await openRouterReadings('u1', [agent('local_u1_d1', 'claude-code')], value)

  for (const readings of [teammate, shared, box, handedOver, otherDevice, claude])
    expect(readings.size).toBe(0)
  expect(asked).toEqual([])
})

test('an agent cannot claim another agent’s reading', async () => {
  const { value } = deps({ 'u1/d1': status([readingOf('opencode', added)]) })

  expect((await openRouterReadings('u1', [own, engine], value)).size).toBe(0)
})

test('an offline computer, or one that stopped reading, shows nothing', async () => {
  const stale = new Date(now - OPENROUTER_READING_MAX_AGE_MS - 1).toISOString()
  const ahead = new Date(now + 10 * 60_000).toISOString()

  expect((await openRouterReadings('u1', [own], deps({}).value)).size).toBe(0)
  expect(
    (
      await openRouterReadings(
        'u1',
        [own],
        deps({ 'u1/d1': status([readingOf('opencode', undefined, { fetchedAt: stale })]) }).value,
      )
    ).size,
  ).toBe(0)
  expect(
    (
      await openRouterReadings(
        'u1',
        [own],
        deps({ 'u1/d1': status([readingOf('opencode', undefined, { fetchedAt: ahead })]) }).value,
      )
    ).size,
  ).toBe(0)
})

test('a failure reads as fixed words, never as a sign-in prompt', () => {
  const quota = openRouterSourceQuota(own, { fetchedAt, error: 'forbidden' })

  expect(quota).toMatchObject({
    available: false,
    reason: 'OpenRouter access denied',
    source: 'openrouter',
    provider: 'opencode',
  })
  for (const error of ['unauthorized', 'rate_limited', 'timeout', 'network'] as const)
    expect(openRouterSourceQuota(own, { fetchedAt, error }).reason).not.toBe('Sign in required')
})

test('the reading stands in for OpenCode and Engine, keeping their identity and read time', async () => {
  const recorded: unknown[] = []
  const record = (quota: unknown) => {
    recorded.push(quota)

    return Promise.resolve()
  }

  for (const instance of [own, engine]) {
    const quota = await fetchRuntimeQuota(instance, {
      record,
      sourceReading: { fetchedAt, data },
    })

    expect(quota).toMatchObject({
      runtimeId: instance.id,
      provider: instance.provider,
      source: 'openrouter',
      fetchedAt,
      available: true,
    })
    expect(quota.windows).toHaveLength(2)
    expect(
      usedUp({ ...quota, windows: quota.windows.map((w) => ({ ...w, usedPercent: 100 })) }),
    ).toBeUndefined()
  }
  // Never kept in the history.
  expect(recorded).toEqual([])
})

test('without a reading, OpenCode and Engine answer as before', async () => {
  expect(await fetchRuntimeQuota(own, { record: () => Promise.resolve() })).toMatchObject({
    available: false,
    reason: 'That computer has not reported usage yet',
  })
  expect(await fetchRuntimeQuota(engine)).toMatchObject({
    available: false,
    reason: 'Mexerica Engine does not report usage',
  })
  // A reading is never applied to a provider with an account of its own.
  expect(
    await fetchRuntimeQuota(agent('local_u1_d1', 'claude-code'), {
      sourceReading: { fetchedAt, data },
    }),
  ).not.toHaveProperty('source')
})

test('an OpenRouter reading is not shared with agents on the same CLI account', async () => {
  const peer = agent('local_u1_d1_codex', 'codex', { accountKey: 'a'.repeat(20) })
  const quotas = await listRuntimeQuotas(
    [agent(own.id, 'opencode', { accountKey: 'a'.repeat(20) }), peer],
    new Map([[own.id, { fetchedAt, data }]]),
  )

  expect(quotas[0]).not.toHaveProperty('sharesQuotaWith')
  expect(quotas[1]).not.toHaveProperty('sharesQuotaWith')
})

test('a gifted Box keeps its free credit', async () => {
  const box = agent(own.id, 'opencode', { box: { provider: 'hetzner' } as never })
  const quotas = await withBoxCredit(
    await listRuntimeQuotas([box], await openRouterReadings('u1', [box], deps({}).value)),
    [box],
    {
      keyHash: () => Promise.resolve('hash'),
      read: () => Promise.resolve({ usage: 1, limit: 5, remaining: 4 }),
      now: () => now,
    },
  )

  expect(quotas[0]?.windows.map((window) => window.id)).toEqual(['free_credit'])
})

test('a fetch just after UTC midnight does not show the previous day’s figures', async () => {
  const lastNight = '2026-12-31T23:59:00.000Z'
  const { value } = deps({
    'u1/d1': status([readingOf('opencode', undefined, { fetchedAt: lastNight })]),
  })

  const readings = await openRouterReadings('u1', [own], {
    ...value,
    now: () => Date.parse('2027-01-01T00:00:00.000Z'),
  })
  const [quota] = await listRuntimeQuotas([own], readings)

  expect(quota).toMatchObject({ available: false, source: 'openrouter', windows: [] })
})

test('the quota route opts into Engine and only returns personal quota to the owner', async () => {
  const owner = 'openrouter-quota-owner'
  const device = 'openrouter-quota-device'
  const cli = agent(`local_${owner}_${device}_opencode`, 'opencode', {
    ownerUserId: owner,
    deviceId: device,
  })
  const embedded = agent(`local_${owner}_${device}_mexerica-engine_${profile}`, 'mexerica-engine', {
    ownerUserId: owner,
    deviceId: device,
    instanceId: profile,
  })
  const at = Date.now()
  const readingTime = { fetchedAt: new Date(at).toISOString() }
  const presence = runtimePresenceStore()

  await presence.claim(owner, device, 'openrouter-test', {
    conn: 'openrouter-test',
    seenAt: at,
    status: status([
      readingOf('opencode', undefined, readingTime),
      readingOf('mexerica-engine', profile, readingTime),
    ]),
  })
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.use('*', async (c, next) => {
    c.set('teamId', 't1')
    c.set('userId', c.req.header('viewer') ?? owner)
    await next()
  })
  registerRuntimeQuotaRoutes(app, (_team, _user, includeEngine) =>
    Promise.resolve(includeEngine ? [cli, embedded] : [cli]),
  )

  try {
    const path = '/agent-runtimes/quota'
    const regular = await app.request(path)

    expect(regular.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await regular.json()).toMatchObject({ quotas: [{ source: 'openrouter' }] })
    const optedIn = await app.request(`${path}?mexericaEngine=1`)

    expect(await optedIn.json()).toMatchObject({
      quotas: [
        { provider: 'opencode', source: 'openrouter' },
        { provider: 'mexerica-engine', source: 'openrouter' },
      ],
    })
    const teammate = await app.request(`${path}?mexericaEngine=1`, { headers: { viewer: 'u2' } })

    expect(JSON.stringify(await teammate.json())).not.toContain('openrouter_budget')
    expect(
      JSON.stringify(await (await app.request(`${path}?mexericaEngine=0`)).json()),
    ).not.toContain('mexerica-engine')
  } finally {
    await presence.clear(owner, device, 'openrouter-test')
  }
})

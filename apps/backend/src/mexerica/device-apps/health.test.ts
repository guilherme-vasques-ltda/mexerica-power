import { expect, test } from 'bun:test'

import { HEALTH_NOTE, healthRequest } from './health'
import { READY_DEVICE_APPS } from './policy'
import { searchBudget } from './search-budget'
import { memoryGrantStore } from './test-doubles'
import { runDeviceApp } from './tools'

import type { LiveTurn } from './live-turn'
import type { DeviceAppToolDeps } from './tools'
import type { DeviceAppCall } from './transport'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const problem = (args: Record<string, unknown>) => {
  const read = healthRequest(args)

  return 'problem' in read ? read.problem : null
}

test('only the three kinds, whole real days in order, at most 31', () => {
  expect(healthRequest({ kinds: ['sleep', 'steps', 'steps'] })).toEqual({
    args: { kinds: ['steps', 'sleep'] },
  })
  const kinds = ['workouts']

  expect(healthRequest({ kinds, from: '2026-12-01', to: '2026-12-31', bpm: true })).toEqual({
    args: { kinds, from: '2026-12-01', to: '2026-12-31' },
  })
  for (const bad of [
    {},
    { kinds: [] },
    { kinds: 'steps' },
    { kinds: ['steps', 'heart_rate'] },
    { kinds, from: '2026-12-01' },
    { kinds, from: '2026-02-30', to: '2026-03-02' },
    { kinds, from: '2026-12-01T10:00:00Z', to: '2026-12-02' },
    { kinds, from: '2026-12-02', to: '2026-12-01' },
    { kinds, from: '2026-12-01', to: '2027-01-01' },
  ])
    expect(problem(bad)).toContain('Nothing was read')
})

const ctx: PreviewToolContext = {
  userId: 'ana',
  teamId: 'team-1',
  sessionId: 'bananafit',
  turnKey: 'turn-1',
  turnOrigin: 'user',
  locale: 'pt-BR',
}
const key = { userId: 'ana', teamId: 'team-1', deviceId: 'ios-1', app: 'health' as const }

function setup(over: Partial<DeviceAppToolDeps> = {}) {
  const calls: DeviceAppCall[] = []
  const grants = memoryGrantStore()
  const deps: DeviceAppToolDeps = {
    enabled: () => true,
    ready: READY_DEVICE_APPS,
    hosts: () =>
      Promise.resolve([
        { deviceId: 'ios-1', label: 'iPhone', platform: 'ios' as const },
        { deviceId: 'mac-1', label: 'Mac', platform: 'macos' as const },
      ]),
    grants,
    liveTurn: () => Promise.resolve({ turnKey: 'turn-1' } as LiveTurn),
    asked: () => Promise.resolve(''),
    member: () => Promise.resolve(true),
    alone: () => Promise.resolve(true),
    keepPrivate: () => Promise.resolve(),
    approve: () => Promise.reject(new Error('no card for a reading')),
    transport: {
      call: (_target, call) => {
        calls.push(call)

        return Promise.resolve({ ok: true, data: { days: [] } })
      },
    },
    searches: searchBudget(),
    ...over,
  }
  const ask = (from: PreviewToolContext = ctx, args: object = { kinds: ['steps'] }) =>
    runDeviceApp(from, { app: 'health', operation: 'daily_summary', arguments: args }, deps)

  return { grants, calls, ask }
}

test('each Bot needs its own permission, and taking it away counts at once', async () => {
  const { grants, calls, ask } = setup()

  await grants.set({ ...key, botId: 'another-bot' }, 'read')
  await grants.set({ ...key, botId: 'bananafit', app: 'contacts' }, 'read')
  expect((await ask()).isError).toBe(true)
  expect(calls).toEqual([])

  await grants.set({ ...key, botId: 'bananafit' }, 'read')
  const read = await ask()

  expect(read.isError).toBeFalsy()
  expect(JSON.stringify(read)).toContain(HEALTH_NOTE.slice(0, 40))
  expect(calls.map(({ app, op, args }) => [app, op, args])).toEqual([
    ['health', 'daily_summary', { kinds: ['steps'] }],
  ])

  await grants.set({ ...key, botId: 'bananafit' }, null)
  expect((await ask()).isError).toBe(true)
  expect(calls).toHaveLength(1)
})

test('an automation, another agent or a request too long reads nothing', async () => {
  const { grants, calls, ask } = setup()

  await grants.set({ ...key, botId: 'bananafit' }, 'read')
  expect((await ask({ ...ctx, turnOrigin: 'schedule' as never })).isError).toBe(true)
  expect((await ask(ctx, { kinds: ['steps'], from: '2026-01-01', to: '2026-12-01' })).isError).toBe(
    true,
  )
  expect(calls).toEqual([])

  const agent = setup({ liveTurn: () => Promise.resolve(null) })

  await agent.grants.set({ ...key, botId: 'bananafit' }, 'read')
  expect((await agent.ask()).isError).toBe(true)
  expect(agent.calls).toEqual([])
})

test('a Bot other people read gets nothing, and one that reads is kept private first', async () => {
  const shared = setup({ alone: () => Promise.resolve(false) })

  await shared.grants.set({ ...key, botId: 'bananafit' }, 'read')
  expect(JSON.stringify(await shared.ask())).toContain('Nothing was read')
  expect(shared.calls).toEqual([])

  const order: string[] = []
  const own = setup({
    keepPrivate: () => {
      order.push('private')

      return Promise.resolve()
    },
    transport: {
      call: async (_target, _call, stillValid) => {
        order.push('read')
        expect(await stillValid?.()).toBe(true)

        return { ok: true, data: { days: [] } }
      },
    },
  })

  await own.grants.set({ ...key, botId: 'bananafit' }, 'read')
  expect((await own.ask()).isError).toBeFalsy()
  expect(order).toEqual(['private', 'read'])

  const failing = setup({ keepPrivate: () => Promise.reject(new Error('no database')) })

  await failing.grants.set({ ...key, botId: 'bananafit' }, 'read')
  await expect(failing.ask()).rejects.toThrow('no database')
  expect(failing.calls).toEqual([])
})

test('a Bot that joins other people during the reading does not get the answer', async () => {
  const seen: boolean[] = []
  let alone = true
  const { grants, ask } = setup({
    alone: () => Promise.resolve(alone),
    transport: {
      call: async (_target, _call, stillValid) => {
        alone = false
        seen.push((await stillValid?.()) ?? true)

        return { ok: false, error: { code: 'not_authorized', message: 'no longer valid' } }
      },
    },
  })

  await grants.set({ ...key, botId: 'bananafit' }, 'read')
  expect((await ask()).isError).toBe(true)
  expect(seen).toEqual([false])
})

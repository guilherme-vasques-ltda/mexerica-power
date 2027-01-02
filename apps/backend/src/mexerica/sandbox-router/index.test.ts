import { expect, test } from 'bun:test'

import { routeSandbox } from './index'

import type { SandboxCandidate, SandboxRequest } from './index'

const request: SandboxRequest = {
  mode: 'auto',
  requires: ['exec'],
  cloudEnabled: true,
  preferSandbox: true,
}
const local: SandboxCandidate = {
  id: 'local',
  provider: 'host',
  kind: 'personal',
  available: true,
  capabilities: ['exec'],
}
const cloud: SandboxCandidate = {
  ...local,
  id: 'task',
  provider: 'boat',
  kind: 'boat',
  hourlyUsd: 1,
  latencyMs: 60,
}
const nested: SandboxCandidate = {
  ...local,
  id: 'container',
  provider: 'docker',
  kind: 'nested',
  capabilities: ['exec', 'isolation'],
  hourlyUsd: 2,
  latencyMs: 20,
}
const choose = (options: Partial<SandboxRequest>, candidates = [local, cloud, nested]) =>
  routeSandbox(candidates, { ...request, ...options })

test('an explicit target must be unique, allowed, ready and capable', () => {
  expect(choose({ targetId: 'local' })).toBe(local)
  expect(choose({ targetId: 'missing' })).toBeNull()
  expect(choose({ targetId: '' })).toBeNull()
  expect(choose({ targetId: 'task' }, [local, cloud, cloud])).toBeNull()
  expect(choose({ targetId: 'task' }, [local, { ...cloud, available: false }])).toBeNull()
  expect(choose({ targetId: 'task', mode: 'private' })).toBeNull()
  expect(choose({ targetId: 'task', requires: ['isolation'] })).toBeNull()
  expect(choose({ targetId: 'task', maxHourlyUsd: 0 })).toBeNull()
})

test('automatic selection respects all requirements and sandbox preference', () => {
  expect(choose({ requires: ['exec', 'isolation'] })).toBe(nested)
  expect(choose({ requires: ['desktop'] })).toBeNull()
  expect(choose({ preferSandbox: false })).toBe(local)
  expect(choose({}, [cloud, local])).toBe(cloud)
  expect(choose({}, [{ ...cloud, available: false }, local])).toBe(local)
  expect(choose({}, [])).toBeNull()
})

test('private and cloud-disabled execution allow only owned infrastructure', () => {
  for (const option of [{ mode: 'private' as const }, { cloudEnabled: false }]) {
    for (const kind of ['boat', 'instabox', 'external'] as const)
      expect(choose(option, [{ ...cloud, kind }])).toBeNull()
    expect(choose(option)).toBe(nested)
    expect(choose(option, [{ ...local, kind: 'stock' }])?.kind).toBe('stock')
    expect(choose(option, [local])).toBe(local)
  }
})

test('a budget applies to every mode, including unknown or invalid prices', () => {
  for (const mode of ['auto', 'private', 'fastest', 'cheapest'] as const)
    expect(choose({ mode, maxHourlyUsd: 0 })).toBeNull()
  expect(choose({ maxHourlyUsd: 1 })).toBe(cloud)
  expect(choose({ maxHourlyUsd: 0 }, [{ ...local, hourlyUsd: 0 }])?.id).toBe(local.id)
  for (const amount of [-1, Infinity, NaN]) {
    expect(choose({ maxHourlyUsd: amount })).toBeNull()
    expect(choose({ maxHourlyUsd: 1 }, [{ ...cloud, hourlyUsd: amount }])).toBeNull()
  }
})

test('price and latency are ranked only from valid measurements', () => {
  expect(choose({ mode: 'cheapest' })).toBe(cloud)
  expect(choose({ mode: 'fastest' })).toBe(nested)
  expect(choose({ mode: 'fastest', maxHourlyUsd: 1 })).toBe(cloud)
  for (const metric of [undefined, -1, Infinity, NaN]) {
    expect(choose({ mode: 'cheapest' }, [{ ...nested, hourlyUsd: metric }])).toBeNull()
    expect(choose({ mode: 'fastest' }, [{ ...nested, latencyMs: metric }])).toBeNull()
  }
})

test('ties use priority then stable id, leaving the input untouched', () => {
  const preferred = { ...cloud, priority: 5 }
  const choices = [nested, preferred]

  expect(choose({}, choices)).toBe(preferred)
  expect(choices).toEqual([nested, preferred])
  expect(choose({}, [cloud, nested])).toBe(nested)
  expect(choose({}, [nested, cloud])).toBe(nested)
})

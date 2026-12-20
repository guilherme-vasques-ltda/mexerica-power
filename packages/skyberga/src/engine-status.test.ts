import { describe, expect, test } from 'bun:test'

import {
  ENGINE_MIN_VERSION,
  engineVersion,
  isEngineStatus,
  olderThan,
  readEngineStatus,
} from './engine-status.ts'

import type { EngineProbe } from './engine-status.ts'

const probe = (over: Partial<EngineProbe> = {}): EngineProbe => ({
  platform: 'darwin',
  driver: () => '/bundle/cua-driver',
  developer: false,
  version: async () => 'cua-driver 0.76.7\n',
  permissions: () => ({ accessibility: true, screen: true }),
  ...over,
})

describe('engine status (MEP-1078)', () => {
  test('a bundled driver with its grants is ready, with its version', async () => {
    expect(await readEngineStatus(probe())).toEqual({ state: 'ready', version: '0.76.7' })
  })

  test('Windows has no grants to ask for', async () => {
    expect(await readEngineStatus(probe({ platform: 'win32', permissions: () => null }))).toEqual({
      state: 'ready',
      version: '0.76.7',
    })
  })

  test('a missing grant names which, after the version is known', async () => {
    expect(
      await readEngineStatus(
        probe({ permissions: () => ({ accessibility: false, screen: false }) }),
      ),
    ).toEqual({ state: 'permission', version: '0.76.7', missing: ['accessibility', 'screen'] })
  })

  test('no driver says where it looked, never the path', async () => {
    expect(await readEngineStatus(probe({ driver: () => undefined }))).toEqual({
      state: 'missing',
      looked: 'app',
    })
    expect(await readEngineStatus(probe({ driver: () => undefined, developer: true }))).toEqual({
      state: 'missing',
      looked: 'developer',
    })
  })

  test('a driver that does not start, or prints no version, is not starting', async () => {
    const crash = probe({ version: () => Promise.reject(new Error('spawn EACCES')) })

    expect(await readEngineStatus(crash)).toEqual({ state: 'not_starting' })
    expect(await readEngineStatus(probe({ version: async () => 'usage' }))).toEqual({
      state: 'not_starting',
    })
  })

  test('an older driver names the found and the required version', async () => {
    expect(await readEngineStatus(probe({ version: async () => '0.73.0' }))).toEqual({
      state: 'outdated',
      version: '0.73.0',
      required: ENGINE_MIN_VERSION,
    })
  })

  test('Linux is unsupported before anything runs', async () => {
    let ran = false
    const status = await readEngineStatus(
      probe({
        platform: 'linux',
        driver: () => {
          ran = true

          return undefined
        },
      }),
    )

    expect(status).toEqual({ state: 'unsupported' })
    expect(ran).toBe(false)
  })

  test('versions parse and compare numerically', () => {
    expect(engineVersion('cua-driver-rs v0.76.7 (abc)')).toBe('0.76.7')
    expect(engineVersion('nothing')).toBeNull()
    expect(olderThan('0.9.0', '0.76.0')).toBe(true)
    expect(olderThan('0.76.0', '0.76.0')).toBe(false)
    expect(olderThan('1.0.0', '0.76.9')).toBe(false)
  })

  test('the preload accepts only the exact shapes', () => {
    expect(isEngineStatus({ state: 'ready', version: '0.76.7' })).toBe(true)
    expect(isEngineStatus({ state: 'missing', looked: 'app' })).toBe(true)
    expect(isEngineStatus({ state: 'permission', version: '0.76.7', missing: ['screen'] })).toBe(
      true,
    )
    expect(isEngineStatus({ state: 'ready', version: '0.76.7', path: '/Users/x' })).toBe(false)
    expect(isEngineStatus({ state: 'missing', looked: '/Applications' })).toBe(false)
    expect(isEngineStatus({ state: 'permission', version: '0.76.7', missing: [] })).toBe(false)
    expect(isEngineStatus({ state: 'ready', version: 'latest' })).toBe(false)
    expect(isEngineStatus({ state: 'other' })).toBe(false)
    expect(isEngineStatus(null)).toBe(false)
  })
})

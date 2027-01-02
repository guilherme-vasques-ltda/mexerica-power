import { describe, expect, test } from 'bun:test'

import { BOX_DRIVERS, boxDriverRegistry } from './registry'
import { fakeBoxDriver } from './testing'

describe('box driver registry', () => {
  test('finds a driver by provider and lists what each one declares', () => {
    const plain = fakeBoxDriver('plain', { pausable: false }).driver
    const rich = {
      ...fakeBoxDriver('rich', { ephemeral: true }).driver,
      snapshot: async () => ({ snapshotId: 's' }),
      resize: async () => {},
    }
    const registry = boxDriverRegistry([plain, rich])

    expect(registry.boxDriver('plain')).toBe(plain)
    expect(registry.boxDriver('rich')).toBe(rich)
    expect(registry.boxProviders()).toEqual([
      { id: 'plain', actions: [], ephemeral: false, macos: false, desktop: false },
      {
        id: 'rich',
        actions: ['pause', 'resume', 'snapshot', 'resize'],
        ephemeral: true,
        macos: false,
        desktop: false,
      },
    ])
  })

  test('has no driver for instabox, k8s or an unknown provider', () => {
    const registry = boxDriverRegistry([fakeBoxDriver('plain').driver])

    expect(registry.boxDriver('instabox')).toBeUndefined()
    expect(registry.boxDriver('k8s')).toBeUndefined()
    expect(registry.boxDriver('nope')).toBeUndefined()
  })

  test('refuses two drivers for one provider and the providers that keep their own path', () => {
    expect(() =>
      boxDriverRegistry([fakeBoxDriver('a').driver, fakeBoxDriver('a').driver]),
    ).toThrow()
    expect(() => boxDriverRegistry([fakeBoxDriver('instabox').driver])).toThrow()
    expect(() => boxDriverRegistry([fakeBoxDriver('k8s').driver])).toThrow()
  })

  test('advertises the SDK cloud accounts without offering managed or local drivers', () => {
    const ids = BOX_DRIVERS.boxProviders().map(({ id }) => id)

    expect(new Set(ids).size).toBe(19)
    for (const id of ids) expect(BOX_DRIVERS.boxDriver(id)?.account).toBeDefined()
    for (const id of ['instabox', 'boat', 'stock', 'docker', 'k8s', 'agentos'])
      expect(ids).not.toContain(id)
    expect(BOX_DRIVERS.boxDriver('instabox')).toBeUndefined()
  })
})

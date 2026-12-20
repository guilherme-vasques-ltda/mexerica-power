// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { knownServices, laterProviders, operation, providers } from './contract'
import { perform } from './routes'
import { snapshot } from './service'

import type { Adapter } from './adapter'
import type { Connection, Scope } from './contract'
import type { Services } from './service'

const scope: Scope = { teamId: 'team-1', userId: 'user-1' }
const target = {
  provider: 'cloudroom',
  project: 'checkout',
  endpoint: 'https://core.example.test',
  agent: 'codex',
} as const
const none = () => Promise.resolve()

function deps(connections: Connection[] = [], saved: unknown[][] = []): Services {
  const adapter: Adapter = {
    validate: () => {},
    verify: (_t, token) => Promise.resolve(`checked ${token}`),
    launch: () => Promise.reject(new Error('unused')),
    status: (_t, _k, remote) => Promise.resolve(remote),
  }

  return {
    store: {
      connections: () => Promise.resolve(connections),
      credentials: () => Promise.reject(new Error('unused')),
      plans: () => Promise.resolve([]),
      find: () => Promise.reject(new Error('unused')),
      create: none,
      save: () => Promise.reject(new Error('unused')),
      connect: (...args) => {
        saved.push(args)
        connections.push(args[1])

        return Promise.resolve()
      },
      reauthorize: none,
      disconnect: none,
      access: none,
      overview: none,
      linkProject: none,
      due: () => Promise.resolve([]),
      markRead: none,
      readInTurn: () => Promise.resolve(false),
      sessionReadAt: () => Promise.resolve(undefined),
    },
    adapters: Object.fromEntries(providers.map((p) => [p, adapter])) as Services['adapters'],
    available: () => [...providers],
    identify: () => Promise.reject(new Error('unused')),
    notify: none,
    audience: () => Promise.resolve('owner'),
    connectQuota: () => Promise.resolve('allowed'),
  }
}

describe('Cloudroom between app and server versions', () => {
  test('the server announces Cloudroom only in the list a newer app reads', async () => {
    const view = await snapshot(deps(), scope)

    expect(view.services).toContain('cloudroom')
    expect(view.providers).not.toContain('cloudroom')
    expect(view.providers).toEqual(providers.filter((p) => !laterProviders.includes(p)))
  })
  test('a newer app connects a Cloudroom destination with endpoint and token', () => {
    const parsed = operation.safeParse({
      kind: 'connect',
      name: 'Checkout',
      target,
      token: 'test-token',
      grants: {},
    })

    expect(parsed.success).toBe(true)
  })
  test('a server that does not know the service refuses it with the plain invalid answer', async () => {
    const op = {
      kind: 'connect',
      name: 'Checkout',
      target: { ...target, provider: 'unknown-service' },
      token: 'test-token',
      grants: {},
    }

    expect(operation.safeParse(op).success).toBe(false)
    await expect(perform(deps(), scope, op)).rejects.toMatchObject({ code: 'plugin_invalid' })
  })
  test('the token is stored apart and never comes back to the app', async () => {
    const saved: unknown[][] = []
    const view = await perform(deps([], saved), scope, {
      kind: 'connect',
      name: 'Checkout',
      target,
      token: 'test-token',
      grants: {},
    })

    expect(saved[0]![2]).toBe('test-token')
    expect(JSON.stringify(view)).not.toContain('test-token')
    expect(view).toMatchObject({ destinations: [{ target, actions: [] }] })
  })
  test('an older app that does not name Cloudroom never gets its connections', async () => {
    const d = deps()
    const connect = { kind: 'connect', name: 'Checkout', target, token: 'test-token', grants: {} }

    expect((await perform(d, scope, connect, knownServices(undefined))).destinations).toEqual([])
    expect((await perform(d, scope, { kind: 'list' }, knownServices(''))).destinations).toEqual([])
    const newer = await perform(d, scope, { kind: 'list' }, knownServices('capy,cloudroom'))

    expect(newer.destinations).toMatchObject([{ target }])
    expect(newer.services).toContain('cloudroom')
  })
  test('the services an app names are read only from known names', () => {
    expect(knownServices('cloudroom,__proto__,constructor,later,capy')).toEqual([
      'cloudroom',
      'capy',
    ])
    expect(knownServices('x'.repeat(5000))).toEqual([])
  })
})

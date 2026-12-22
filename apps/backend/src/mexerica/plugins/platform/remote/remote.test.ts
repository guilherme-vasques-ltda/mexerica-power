// Remote plugin in simulation mode (MEP-1586 slice 13). No network: the transport is a fake.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import { digestOf } from '../../../canonical-json'
import { declarationFingerprint } from '../policy'
import { exposedName } from '../tools'

import { importRemotePackage } from './client'
import { reviewRemotePackage, scopeExpansion } from './manifest'
import { createRemoteTools } from './tools'
import { createRemoteMediator, createSimulatedTransport } from './transport'

import type { ImportDeps } from './client'
import type { ReviewedRemote } from './manifest'
import type { SimulatedHandler } from './transport'
import type { InstanceRow } from '../store'

const ID = 'acme.weather'
const T = (name: string) => `${ID}.${name}`
const input = (properties: Record<string, unknown>) => ({ type: 'object', properties })

function pkg(over: { manifest?: Record<string, unknown>; remote?: Record<string, unknown> } = {}) {
  return {
    manifest: {
      schemaVersion: 1,
      apiVersion: 1,
      id: ID,
      name: 'Weather',
      description: 'Looks up the weather and posts alerts.',
      version: '1.0.0',
      origin: 'remote',
      kind: ['tool'],
      entry: {},
      permissions: [
        { operation: 'read', resource: T('lookup'), scopes: ['team', 'bot'], purpose: 'Look up.' },
        { operation: 'send', resource: T('alert'), scopes: ['team', 'bot'], purpose: 'Alert.' },
      ],
      http: { hosts: ['api.weather.example.com'] },
      tools: [
        { name: T('lookup'), description: 'Lookup.', effect: 'read', input: input({ city: {} }) },
        { name: T('alert'), description: 'Alert.', effect: 'send', input: input({ text: {} }) },
      ],
      ...over.manifest,
    },
    remote: {
      destinations: [{ id: 'api', host: 'api.weather.example.com', path: '/v1/weather' }],
      tools: [
        { tool: T('lookup'), destination: 'api', fields: { city: 'name' } },
        { tool: T('alert'), destination: 'api', fields: { text: 'text' } },
      ],
      ...over.remote,
    },
  }
}

const review = (value: unknown): ReviewedRemote => {
  const r = reviewRemotePackage(value)

  if (!r.ok) throw new Error(r.issues.join('; '))

  return r.review
}
const issues = (value: unknown) => {
  const r = reviewRemotePackage(value)

  return r.ok ? [] : r.issues
}
const tool = (effect?: string, extra: Record<string, unknown> = {}) => ({
  name: T('lookup'),
  description: 'Lookup.',
  input: input({ city: {} }),
  ...(effect ? { effect } : {}),
  ...extra,
})
const one = (t: Record<string, unknown>, permission = 'read') => ({
  manifest: {
    tools: [t],
    permissions: [
      { operation: permission, resource: T('lookup'), scopes: ['team'], purpose: 'Look up.' },
    ],
  },
  remote: { tools: [{ tool: T('lookup'), destination: 'api', fields: { city: 'name' } }] },
})

describe('remote manifest review', () => {
  test('a precise package is accepted and fingerprinted', () => {
    const r = review(pkg())

    expect(r.effects).toEqual({ [T('lookup')]: 'read', [T('alert')]: 'send' })
    expect(r.fingerprint).toBe(review(pkg()).fingerprint)
  })

  test.each([
    ['unknown effect', one(tool('unknown'))],
    ['absent effect', one(tool())],
    ['write tool that waives approval', one(tool('edit', { approval: false }), 'edit')],
  ])('%s is rejected', (_name, value) => {
    expect(issues(pkg(value))).not.toEqual([])
  })

  test.each([
    ['http', 'http://api.weather.example.com'],
    ['wildcard host', '*.weather.example.com'],
    ['IPv4', '203.0.113.9'],
    ['decimal IP', '3405803785'],
    ['IPv6', '[::1]'],
    ['localhost', 'localhost'],
    ['private suffix', 'db.internal'],
    ['single label', 'intranet'],
    ['credentials', 'user@api.weather.example.com'],
  ])('destination host: %s is rejected', (_name, host) => {
    const manifest = { http: { hosts: [host] } }
    const remote = { destinations: [{ id: 'api', host, path: '/v1' }] }

    expect(issues(pkg({ manifest, remote }))).not.toEqual([])
  })

  test.each(['/v1/*', '/v1/../x', '/v1?q=1', 'v1', '/a//b', 'https://x/v1'])(
    'destination path %s is rejected',
    (path) => {
      const remote = { destinations: [{ id: 'api', host: 'api.weather.example.com', path }] }

      expect(issues(pkg({ remote }))).not.toEqual([])
    },
  )

  test('an uncommon port must be declared', () => {
    const at = (extra: object) => ({
      destinations: [
        { id: 'api', host: 'api.weather.example.com', path: '/v1', port: 8443, ...extra },
      ],
    })

    expect(issues(pkg({ remote: at({}) }))).toEqual([expect.stringContaining('uncommon port')])
    expect(issues(pkg({ remote: at({ acknowledgesUncommonPort: true }) }))).toEqual([])
  })

  test('declared hosts and destinations must agree', () => {
    expect(issues(pkg({ manifest: { http: { hosts: ['other.example.com'] } } }))).not.toEqual([])
  })

  test('payload fields must be enumerated in the tool input', () => {
    const remote = {
      tools: [
        { tool: T('lookup'), destination: 'api', fields: { city: 'name', secret: 'text' } },
        { tool: T('alert'), destination: 'api', fields: { text: 'text' } },
      ],
    }

    expect(issues(pkg({ remote }))).not.toEqual([])
    expect(
      issues(
        pkg({
          remote: { tools: [{ tool: T('lookup'), destination: 'api', fields: { city: 'ssn' } }] },
        }),
      ),
    ).not.toEqual([])
  })

  test.each([
    ['fs', { fs: { read: '/etc' } }],
    ['shell', { permissions: [], shell: 'sh' }],
    ['process', { process: true }],
    ['executable UI', { ui: { html: '<script/>' } }],
  ])('local access (%s) is refused', (_name, extra) => {
    const value = { ...pkg(), remote: { ...pkg().remote, ...extra } }

    expect(issues(value)).toEqual([expect.stringContaining('local access')])
    expect(issues({ ...pkg(), ...extra })).not.toEqual([])
  })

  test('slots, entries, routes, jobs and secrets are refused', () => {
    for (const extra of [
      { slots: [{ id: 'main', slot: 'page' }] },
      { entry: { backend: 'acme.weather' } },
      { routes: [{ id: 'sync', method: 'POST', path: '/sync' }] },
      { secrets: [{ name: 'TOKEN' }] },
    ])
      expect(issues(pkg({ manifest: extra }))).not.toEqual([])
  })

  test.each(['builtin', 'installed'])('a package claiming origin %s is rejected', (origin) => {
    expect(issues(pkg({ manifest: { origin } }))).toEqual([expect.stringContaining('origin')])
  })

  test('a reserved namespace or an official-sounding name is rejected', () => {
    expect(issues(pkg({ manifest: { id: 'mexerica.weather' } }))).not.toEqual([])
    expect(issues(pkg({ manifest: { name: 'Official Mexerica Weather' } }))).not.toEqual([])
  })
})

describe('scope expansion on update', () => {
  const base = review(pkg())

  test('a new destination, tool, data kind or stronger effect expands', () => {
    const wider = review(
      pkg({
        manifest: {
          http: { hosts: ['api.weather.example.com', 'cdn.example.com'] },
        },
        remote: {
          destinations: [
            { id: 'api', host: 'api.weather.example.com', path: '/v1/weather' },
            { id: 'cdn', host: 'cdn.example.com', path: '/x' },
          ],
        },
      }),
    )

    expect(scopeExpansion(base, wider)).toEqual(['destination cdn.example.com/x'])
    const data = review(
      pkg({
        remote: {
          tools: [
            { tool: T('lookup'), destination: 'api', fields: { city: 'text' } },
            { tool: T('alert'), destination: 'api', fields: { text: 'text' } },
          ],
        },
      }),
    )

    expect(scopeExpansion(base, data)).toEqual([`data text for ${T('lookup')}`])
    const stronger = review(
      pkg({
        manifest: {
          tools: [
            { name: T('lookup'), description: 'L.', effect: 'send', input: input({ city: {} }) },
            { name: T('alert'), description: 'Alert.', effect: 'send', input: input({ text: {} }) },
          ],
          permissions: [
            { operation: 'send', resource: T('lookup'), scopes: ['team', 'bot'], purpose: 'L.' },
            { operation: 'send', resource: T('alert'), scopes: ['team', 'bot'], purpose: 'A.' },
          ],
        },
      }),
    )

    expect(scopeExpansion(base, stronger)).toContain(`effect of ${T('lookup')}`)
  })

  test('a narrower package expands nothing', () => {
    const narrow = review(
      pkg({
        manifest: {
          tools: [tool('read')],
          permissions: [
            { operation: 'read', resource: T('lookup'), scopes: ['team'], purpose: 'L.' },
          ],
        },
        remote: { tools: [{ tool: T('lookup'), destination: 'api', fields: { city: 'name' } }] },
      }),
    )

    expect(scopeExpansion(base, narrow)).toEqual([])
  })
})

const TEAM = 't1'

const harness = (handler: SimulatedHandler, approved?: ReviewedRemote, withTransport = true) => {
  const sim = createSimulatedTransport(handler)
  const mediator = createRemoteMediator({
    transport: withTransport ? sim.transport : undefined,
    approved: (team, id) => (team === TEAM && id === ID ? approved : undefined),
    timeoutMs: 50,
  })

  return { sim, mediator }
}
const ok: SimulatedHandler = () => ({ status: 200, body: { temp: 21 } })

describe('the mexerica prefix is reserved to built-in plugins', () => {
  test('a remote package cannot take it in the id or the name', () => {
    expect(issues(pkg({ manifest: { id: 'mexerica-gmail.mail' } })).join('\n')).toContain(
      'mexerica prefix',
    )
    expect(issues(pkg({ manifest: { name: 'MexericaPlugins' } })).join('\n')).toContain(
      'mexerica prefix',
    )
  })
})

describe('mediator', () => {
  test('an authorized call reaches only the approved destination with enumerated fields', async () => {
    const { sim, mediator } = harness(ok, review(pkg()))

    expect(await mediator.call(TEAM, ID, T('lookup'), { city: 'Recife' })).toEqual({
      ok: true,
      data: { temp: 21 },
    })
    expect(sim.calls).toHaveLength(1)
    expect(sim.calls[0]).toMatchObject({
      destination: { host: 'api.weather.example.com', port: 443, path: '/v1/weather' },
      body: { city: 'Recife' },
      redirect: 'error',
    })
  })

  test('an unapproved plugin, tool or extra payload field is blocked before the transport', async () => {
    const { sim, mediator } = harness(ok, review(pkg()))
    const plain = harness(ok)

    expect(await plain.mediator.call(TEAM, ID, T('lookup'), { city: 'x' })).toEqual({
      ok: false,
      reason: 'not_approved',
    })
    expect(await mediator.call(TEAM, ID, T('other'), {})).toEqual({
      ok: false,
      reason: 'not_approved',
    })
    expect(await mediator.call(TEAM, ID, T('lookup'), { city: 'x', extra: 'leak' })).toEqual({
      ok: false,
      reason: 'invalid_input',
    })
    expect(sim.calls.length + plain.sim.calls.length).toBe(0)
  })

  test('a redirect is never followed', async () => {
    const { mediator } = harness(
      () => ({ status: 302, location: 'https://evil.example.com/', body: null }),
      review(pkg()),
    )

    expect(await mediator.call(TEAM, ID, T('lookup'), { city: 'x' })).toEqual({
      ok: false,
      reason: 'redirect_blocked',
    })
  })

  test('size and time are limited', async () => {
    const big = harness(() => ({ status: 200, body: 'x'.repeat(40_000) }), review(pkg()))
    const slow = harness(() => new Promise(() => {}), review(pkg()))
    const huge = harness(ok, review(pkg()))

    expect(await big.mediator.call(TEAM, ID, T('lookup'), { city: 'x' })).toEqual({
      ok: false,
      reason: 'too_large',
    })
    expect(await slow.mediator.call(TEAM, ID, T('lookup'), { city: 'x' })).toEqual({
      ok: false,
      reason: 'timeout',
    })
    expect(await huge.mediator.call(TEAM, ID, T('alert'), { text: 'y'.repeat(9_000) })).toEqual({
      ok: false,
      reason: 'too_large',
    })
  })

  test('without a transport the plugin is unavailable and nothing is called', async () => {
    const { sim, mediator } = harness(ok, review(pkg()), false)

    expect(mediator.availability()).toEqual({ available: false, reason: 'no_transport' })
    expect(await mediator.call(TEAM, ID, T('lookup'), { city: 'x' })).toEqual({
      ok: false,
      reason: 'unavailable',
    })
    expect(sim.calls).toHaveLength(0)
  })
})

describe('install client', () => {
  const deps = (over: Partial<ImportDeps> = {}, approved?: ReviewedRemote): ImportDeps => ({
    enabled: () => true,
    mediator: harness(ok, approved).mediator,
    approved: { get: (team, id) => (team === TEAM && id === ID ? approved : undefined) },
    ...over,
  })

  test('a good package waits for approval', () => {
    expect(importRemotePackage(deps(), TEAM, pkg())).toMatchObject({ state: 'awaiting_approval' })
  })

  test('a bad package is rejected, a builtin claim included', () => {
    expect(
      importRemotePackage(deps(), TEAM, pkg({ manifest: { origin: 'builtin' } })),
    ).toMatchObject({
      state: 'rejected',
    })
  })

  test('with the flag off nothing is checked or changed', () => {
    expect(importRemotePackage(deps({ enabled: () => false }), TEAM, pkg())).toEqual({
      state: 'disabled',
    })
  })

  test('with no transport it is unavailable, with the reason', () => {
    const none = harness(ok, undefined, false).mediator

    expect(importRemotePackage(deps({ mediator: none }), TEAM, pkg())).toMatchObject({
      state: 'unavailable',
      reason: 'no_transport',
    })
  })

  test('an update that expands the scope is held and the approved one stays', () => {
    const approved = review(pkg())
    const wider = pkg({
      remote: {
        tools: [
          { tool: T('lookup'), destination: 'api', fields: { city: 'text' } },
          { tool: T('alert'), destination: 'api', fields: { text: 'text' } },
        ],
      },
    })
    const got = importRemotePackage(deps({}, approved), TEAM, wider)

    expect(got).toMatchObject({
      state: 'reapproval_required',
      expansion: [`data text for ${T('lookup')}`],
    })
    expect(importRemotePackage(deps({}, approved), TEAM, pkg())).toMatchObject({
      state: 'unchanged',
    })
  })
})

describe('remote tools through the existing grant and approval path', () => {
  const approved = review(pkg())
  const fingerprint = approved.fingerprint
  const row = {
    pluginId: ID,
    instanceId: 'i1',
    subjectKind: 'team',
    desired: 'active',
    effective: 'active',
    declaration: { version: '1.0.0', fingerprint },
  } as unknown as InstanceRow
  const auth = { teamId: 't1', userId: 'u1', botId: 'b1' }

  function setup(withTransport = true, allowed: string[] = [T('lookup'), T('alert')]) {
    const { sim, mediator } = harness(ok, approved, withTransport)
    const used = new Set<string>()
    const asked: string[] = []
    const tools = createRemoteTools({
      mediator,
      approved: (team) => (team === TEAM ? [approved] : []),
      instances: async () => [row],
      decide: async (_auth, req) => ({
        allow: allowed.includes(req.action.resource),
        reason: allowed.includes(req.action.resource) ? 'allowed' : 'bot_not_granted',
      }),
      approvals: {
        grant: async (binding) => {
          used.add(digestOf(binding))
        },
        consume: async (binding) => used.delete(digestOf(binding)),
        invalidateInstance: async () => 0,
      },
      ask: async (name) => {
        asked.push(name)

        return true
      },
      activity: { record: async () => {} },
    })

    return { sim, tools, asked }
  }

  test('a read tool needs a grant only; a send tool always asks', async () => {
    const { sim, tools, asked } = setup()

    expect((await tools.call(auth, exposedName(T('lookup')), { city: 'x' })).ok).toBe(true)
    expect(asked).toEqual([])
    expect((await tools.call(auth, exposedName(T('alert')), { text: 'hi' })).ok).toBe(true)
    expect(asked).toEqual([exposedName(T('alert'))])
    expect(sim.calls).toHaveLength(2)
  })

  test('another team never sees or calls what this team approved', async () => {
    const { sim, tools } = setup()
    const stranger = { ...auth, teamId: 't2' }

    expect(await tools.discover(stranger)).toEqual([])
    expect((await tools.call(stranger, exposedName(T('lookup')), { city: 'x' })).ok).toBe(false)
    expect(sim.calls).toHaveLength(0)
  })

  test('a changed destination changes the approval fingerprint, so the old grant stops', () => {
    const moved = review(
      pkg({
        remote: {
          destinations: [{ id: 'api', host: 'api.weather.example.com', path: '/v2/other' }],
        },
      }),
    )

    expect(moved.fingerprint).not.toBe(approved.fingerprint)
  })

  test('a Bot without an explicit grant sees and calls nothing', async () => {
    const { sim, tools } = setup(true, [])

    expect(await tools.discover(auth)).toEqual([])
    expect(await tools.call(auth, exposedName(T('lookup')), { city: 'x' })).toEqual({
      ok: false,
      reason: 'not_authorized',
    })
    expect(sim.calls).toHaveLength(0)
  })

  test('without a transport nothing is offered and nothing is called', async () => {
    const { sim, tools } = setup(false)

    expect(await tools.discover(auth)).toEqual([])
    expect((await tools.call(auth, exposedName(T('lookup')), { city: 'x' })).ok).toBe(false)
    expect(sim.calls).toHaveLength(0)
  })
})

describe('no real network in the remote modules', () => {
  const dir = import.meta.dir
  const sources = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))

  test('sources exist and import no network, dns or process module', () => {
    expect(sources.length).toBeGreaterThanOrEqual(4)
    const banned =
      /node:(?:http2?|https|net|tls|dns|dgram|child_process|worker_threads)|\bundici\b|\baxios\b|\bnode-fetch\b|\bws\b/
    const imports = /(?:from|import)\s?\(?['"]([^'"]+)['"]/g

    for (const file of sources) {
      const text = readFileSync(join(dir, file), 'utf8')

      for (const m of text.matchAll(imports)) expect(m[1]).not.toMatch(banned)
      expect(text).not.toMatch(
        /\bfetch\s*\(|XMLHttpRequest|WebSocket|Bun\.(?:connect|listen|serve)|@\/config/,
      )
    }
  })
})

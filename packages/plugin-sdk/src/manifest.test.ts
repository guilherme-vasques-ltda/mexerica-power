import { describe, expect, test } from 'bun:test'

import { definePlugin, isReadOnlyTool, toolNeedsApproval, validateManifest } from './manifest'
import { createFakeClock, manifestFixture, validManifest } from './testing'

import type { PluginManifestInput } from './manifest'

const issues = (input: unknown) => {
  const result = validateManifest(input)

  if (result.ok) throw new Error('expected an invalid manifest')

  return result.issues.join('\n')
}

const bad = (patch: Record<string, unknown>) => ({ ...manifestFixture(), ...patch })

describe('valid manifests', () => {
  test('the fixture validates and serializes without secret values', () => {
    const manifest = validManifest()

    expect(manifest.secrets).toEqual([{ name: 'NOTES_TOKEN', required: true }])
    expect(JSON.stringify(manifest)).not.toMatch(/value|password|token":/i)
    expect(validateManifest(JSON.parse(JSON.stringify(manifest)))).toEqual({ ok: true, manifest })
  })

  test('built-in plugins may use a reserved namespace', () => {
    const manifest = definePlugin(
      manifestFixture({
        id: 'mexerica.whatsapp',
        origin: 'builtin',
        kind: ['channel'],
        slots: [],
        entry: { backend: 'mexerica.whatsapp' },
        tools: [],
        events: { publish: [], subscribe: [] },
      }),
    )

    expect(manifest.id).toBe('mexerica.whatsapp')
  })

  test('a remote plugin declares a host and ships no client', () => {
    const remote = validateManifest(
      manifestFixture({ origin: 'remote', entry: { backend: 'acme.notes' }, slots: [] }),
    )

    expect(remote.ok).toBe(true)
  })

  test('definePlugin freezes the result and throws on invalid input', () => {
    expect(Object.isFrozen(validManifest())).toBe(true)
    expect(() => definePlugin(bad({ schemaVersion: 2 }) as PluginManifestInput)).toThrow(
      /Invalid plugin manifest/,
    )
  })
})

describe('invalid manifests', () => {
  test('rejects unknown versions', () => {
    expect(issues(bad({ schemaVersion: 2 }))).toContain('schemaVersion')
    expect(issues(bad({ apiVersion: 9 }))).toContain('apiVersion')
  })

  test('rejects reserved namespaces for non built-in plugins', () => {
    expect(issues(bad({ id: 'mexerica.notes' }))).toContain('reserved')
    expect(issues(bad({ id: 'v1.notes' }))).toContain('reserved')
  })

  test('rejects the mexerica prefix in id and name for non built-in plugins, however written', () => {
    expect(issues(bad({ id: 'mexerica-gmail.mail' }))).toContain('mexerica prefix')
    expect(issues(bad({ name: 'MexericaPlugins' }))).toContain('mexerica prefix')
    expect(issues(bad({ name: 'ＭＥＸＥＲＩＣＡ Mail' }))).toContain('mexerica prefix')
    expect(issues(bad({ origin: 'remote', id: 'mexerica-gmail.mail' }))).toContain(
      'mexerica prefix',
    )
    expect(validateManifest(bad({ name: 'Notes for Mexerica' })).ok).toBe(true)
  })

  test('rejects malformed ids and duplicates inside a manifest', () => {
    expect(issues(bad({ id: 'Notes' }))).toContain('id')
    expect(issues(bad({ kind: ['page', 'page'] }))).toContain('duplicate kind')
    const tool = manifestFixture().tools![0]

    expect(issues(bad({ tools: [tool, tool] }))).toContain('duplicate tools')
  })

  test('rejects entries that are paths or files', () => {
    for (const backend of ['./evil.js', '../x', '/abs/path', 'acme.notes.ts', 'C:\\x']) {
      expect(issues(bad({ entry: { backend } }))).toContain('entry')
    }
  })

  test('rejects invalid and wildcard hosts', () => {
    for (const hosts of [
      ['*.example.com'],
      ['https://example.com'],
      ['example.com/path'],
      ['example.com:8080'],
      ['localhost'],
      ['10.0.0.1'],
      ['EXAMPLE.com'],
      ['nodot'],
    ]) {
      expect(validateManifest(bad({ http: { hosts } })).ok).toBe(false)
    }
  })

  test('rejects a secret that carries a value', () => {
    const result = validateManifest(bad({ secrets: [{ name: 'NOTES_TOKEN', value: 'abc' }] }))

    expect(result.ok).toBe(false)
    expect(issues(bad({ secrets: [{ name: 'notes-token' }] }))).toContain('UPPER_SNAKE_CASE')
  })

  test('rejects unqualified tool names and foreign events', () => {
    const tool = manifestFixture().tools![0]!

    expect(issues(bad({ tools: [{ ...tool, name: 'acme.other.list' }] }))).toContain(
      'start with the plugin id',
    )
    expect(issues(bad({ events: { publish: ['acme.other.changed'], subscribe: [] } }))).toContain(
      'events',
    )
  })

  test('rejects reserved route prefix and absolute-looking paths', () => {
    expect(issues(bad({ routes: [{ id: 'x', method: 'GET', path: '/v1/x' }] }))).toContain(
      'reserved',
    )
    expect(validateManifest(bad({ routes: [{ id: 'x', method: 'GET', path: '/../x' }] })).ok).toBe(
      false,
    )
  })

  test('rejects oversized and too deep documents', () => {
    expect(issues(bad({ description: 'x'.repeat(300) }))).toContain('description')
    expect(issues(bad({ name: 'x'.repeat(70_000) }))).toContain('too large')
    let deep: Record<string, unknown> = {}

    for (let i = 0; i < 12; i++) deep = { deep }
    expect(issues(bad({ extra: deep }))).toContain('too deep')
    const tool = manifestFixture().tools![0]!

    expect(
      issues(bad({ tools: [{ ...tool, input: { a: { b: { c: { d: { e: 1 } } } } } }] })),
    ).toContain('too deep')
  })

  test('rejects remote plugins with client code or no host', () => {
    expect(issues(bad({ origin: 'remote' }))).toContain('remote plugins ship no client')
    expect(
      issues(bad({ origin: 'remote', entry: { backend: 'acme.notes' }, http: { hosts: [] } })),
    ).toContain('declare their host')
  })

  test('rejects non-objects without throwing', () => {
    expect(validateManifest(null).ok).toBe(false)
    expect(validateManifest('x').ok).toBe(false)
    expect(validateManifest(10n as never).ok).toBe(false)
  })
})

describe('tool effects', () => {
  test('an effect left out is unknown and never read-only', () => {
    const { effect: _omit, ...rest } = manifestFixture().tools![0]!
    const manifest = validManifest({ tools: [rest] })
    const tool = manifest.tools[0]!

    expect(tool.effect).toBe('unknown')
    expect(isReadOnlyTool(tool)).toBe(false)
    expect(toolNeedsApproval(tool)).toBe(true)
  })

  test('only read skips approval by default', () => {
    expect(toolNeedsApproval({ effect: 'read' })).toBe(false)
    expect(toolNeedsApproval({ effect: 'send' })).toBe(true)
    expect(toolNeedsApproval({ effect: 'read', approval: true })).toBe(true)
  })

  test('an unrecognized effect is rejected', () => {
    const tool = manifestFixture().tools![0]!

    expect(validateManifest(bad({ tools: [{ ...tool, effect: 'safe' }] })).ok).toBe(false)
  })
})

describe('fake clock', () => {
  test('advances only when told', () => {
    const clock = createFakeClock(1000)

    expect(clock.now()).toBe(1000)
    expect(clock.advance(500)).toBe(1500)
  })
})

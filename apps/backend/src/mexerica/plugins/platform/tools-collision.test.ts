import { expect, test } from 'bun:test'

import { validManifest } from '@mexerica/plugin-sdk/testing'

import { declarationFingerprint } from './policy'
import { createPlatformTools, exposedName } from './tools'

import type { InstanceRow } from './store'

const plugin = (id: string, tool: string) =>
  validManifest({
    id,
    origin: 'builtin',
    secrets: [],
    events: { publish: [], subscribe: [] },
    permissions: [{ operation: 'read', resource: tool, scopes: ['team', 'bot'], purpose: 'Read.' }],
    tools: [
      {
        name: tool,
        description: 'Reads.',
        effect: 'read',
        input: { type: 'object', properties: {} },
        output: { type: 'object' },
      },
    ],
  })
const auth = { teamId: 't1', userId: 'u1', botId: 'b1' }

function toolsFor(...manifests: ReturnType<typeof plugin>[]) {
  const rows = manifests.map(
    (m) =>
      ({
        pluginId: m.id,
        instanceId: 'main',
        subjectKind: 'team',
        desired: 'active',
        effective: 'active',
        declaration: { version: m.version, fingerprint: declarationFingerprint(m) },
      }) as unknown as InstanceRow,
  )

  return createPlatformTools({
    manifests: () => manifests,
    instances: async () => rows,
    decide: async () => ({ allow: true, reason: 'allowed' }),
    approvals: {
      grant: async () => {},
      consume: async () => true,
      invalidateInstance: async () => 0,
    },
    ask: async () => true,
    invoke: async () => ({ ok: true }),
  })
}

test('two different tools that flatten to one exposed name are both refused', async () => {
  const a = plugin('acme.a-b', 'acme.a-b.x')
  const b = plugin('acme.a', 'acme.a.b-x')
  const c = plugin('acme.fine', 'acme.fine.x')

  expect(exposedName('acme.a-b.x')).toBe(exposedName('acme.a.b-x'))
  const offered = (await toolsFor(a, b, c).discover(auth)).map((o) => o.name)

  expect(offered).toEqual([exposedName('acme.fine.x')])
  expect(await toolsFor(a, b).call(auth, exposedName('acme.a-b.x'), {})).toEqual({
    ok: false,
    reason: 'not_authorized',
  })
  expect((await toolsFor(a).discover(auth)).map((o) => o.name)).toEqual([exposedName('acme.a-b.x')])
})

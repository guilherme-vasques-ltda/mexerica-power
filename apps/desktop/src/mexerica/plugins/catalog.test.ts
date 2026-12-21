// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  capabilitiesPath,
  catalogPath,
  decodeCatalog,
  platformAnnounced,
} from '../../../shared/mexerica/plugin-catalog.ts'
import { pluginRequest } from './request.ts'

const plugin = {
  id: 'mexerica.capy',
  name: 'Capy',
  description: 'Delegates.',
  version: '1.0.0',
  origin: 'builtin',
  kind: ['delegation'],
  state: 'available',
}

test('only the exact announced version counts', () => {
  assert.equal(platformAnnounced({ platform: { version: 1, apiVersion: 1 } }), true)
  for (const value of [
    null,
    {},
    { platform: null },
    { platform: { version: 2, apiVersion: 1 } },
    { platform: { version: 1, apiVersion: 2 } },
    { platform: { version: '1', apiVersion: 1 } },
    { services: [] },
  ])
    assert.equal(platformAnnounced(value), false)
})

test('a valid catalog decodes and drops unknown fields', () => {
  const decoded = decodeCatalog({
    version: 1,
    plugins: [{ ...plugin, entry: { backend: 'x' }, permissions: [] }],
  })

  assert.deepEqual(decoded, [plugin])
})

test('a malformed catalog is rejected whole', () => {
  for (const value of [
    null,
    [],
    { version: 2, plugins: [] },
    { version: 1 },
    { version: 1, plugins: [plugin, { ...plugin, id: '' }] },
    { version: 1, plugins: [{ ...plugin, kind: [1] }] },
    { version: 1, plugins: [{ ...plugin, origin: 3 }] },
    { version: 1, plugins: [{ ...plugin, state: null }] },
    { version: 1, plugins: Array.from({ length: 201 }, () => plugin) },
  ])
    assert.equal(decodeCatalog(value), null)
})

test('the origins the server really sends decode: builtin, installed and remote', () => {
  const rows = ['builtin', 'installed', 'remote'].map((origin) => ({
    ...plugin,
    id: `acme.${origin}`,
    origin,
  }))

  assert.deepEqual(
    decodeCatalog({ version: 1, plugins: rows })?.map((row) => row.origin),
    ['builtin', 'installed', 'remote'],
  )
})

test('an item with an origin or state this app does not know is left out, the catalog stays', () => {
  const decoded = decodeCatalog({
    version: 1,
    plugins: [
      { ...plugin, id: 'acme.future', origin: 'official' },
      { ...plugin, id: 'acme.later', state: 'ready' },
      plugin,
    ],
  })

  assert.deepEqual(decoded, [plugin])
})

test('paths are fixed GETs under the versioned prefix and encode the team', () => {
  assert.equal(capabilitiesPath('t/1'), '/mexerica-plugins/v1/t%2F1/capabilities')
  assert.equal(catalogPath('team'), '/mexerica-plugins/v1/team/catalog')
})

test('contract, app N-1 side: the old operations keep their route and body', () => {
  assert.deepEqual(pluginRequest('team', { kind: 'list' }), {
    method: 'POST',
    path: '/mexerica-plugins/team?services=capy,devin,cursor,paradev,t3,cloudroom',
    body: { kind: 'list' },
  })
})

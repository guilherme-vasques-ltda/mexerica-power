import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  catalogProject,
  catalogStartRoute,
  isQueryCatalogCard,
  parseCatalogCapabilities,
  parseCatalogConnections,
} from './contract.ts'

test('a new renderer against an older server never starts a restricted connector through the generic route', () => {
  const old = parseCatalogCapabilities({ composioCatalog: true, composioConnections: true })

  for (const service of ['sentry', 'posthog', 'brave_search', 'context7', 'firecrawl']) {
    assert.equal(catalogStartRoute(service, old), null)
  }
  assert.equal(catalogStartRoute('fixture_service', old), 'start')
  assert.equal(catalogStartRoute('posthog_mcp', old), null)
  assert.equal(isQueryCatalogCard('posthog_mcp'), true)
})

test('only recognized capabilities expose the matching specialized route or MCP guide', () => {
  const announced = parseCatalogCapabilities({
    composioCatalog: true,
    composioConnections: true,
    composioProjectConnectors: true,
    composioHostedPersonalKey: ['posthog', 'brave_search', 'unknown'],
    composioBraveQuery: true,
    mcpQueryProfiles: ['firecrawl', 'unknown', 'firecrawl'],
  })

  assert.deepEqual(announced.personalKeys, ['posthog', 'brave_search'])
  assert.deepEqual(announced.mcpQueryProfiles, ['firecrawl'])
  assert.equal(catalogStartRoute('sentry', announced), 'start-project')
  assert.equal(catalogStartRoute('sentry', announced, 'existing'), null)
  assert.equal(catalogStartRoute('posthog', announced), 'start-personal-key')
  assert.equal(catalogStartRoute('brave_search', announced), 'start-personal-key')
  assert.equal(catalogStartRoute('firecrawl', announced), null)
  assert.equal(
    catalogStartRoute('brave_search', parseCatalogCapabilities({ composioBraveQuery: true })),
    null,
  )
  assert.deepEqual(parseCatalogCapabilities({ mcpQueryProfiles: ['context7'] }), {
    catalog: false,
    connections: false,
    mcpQueryProfiles: ['context7'],
  })
})

test('the Mintlify search needs a server that announces it, and never takes the Plugins service', () => {
  const old = parseCatalogCapabilities({ mcpQueryProfiles: ['context7', 'firecrawl'] })
  const current = parseCatalogCapabilities({ mcpQueryProfiles: ['context7', 'mintlify_search'] })

  assert.deepEqual(old.mcpQueryProfiles, ['context7', 'firecrawl'])
  assert.deepEqual(current.mcpQueryProfiles, ['context7', 'mintlify_search'])
  assert.equal(isQueryCatalogCard('mintlify'), false)
})

test('validates project fields and reads the additive status without requiring it', () => {
  assert.deepEqual(
    catalogProject({ toolkit: 'sentry', organization: 'fixture-org', projectId: '123' }),
    {
      toolkit: 'sentry',
      organization: 'fixture-org',
      projectId: '123',
    },
  )
  assert.deepEqual(catalogProject({ toolkit: 'posthog', region: 'eu', projectId: '42' }), {
    toolkit: 'posthog',
    region: 'eu',
    projectId: '42',
  })
  assert.equal(catalogProject({ toolkit: 'posthog', region: 'unknown', projectId: '42' }), null)
  assert.equal(catalogProject({ toolkit: 'sentry', organization: 'fixture', projectId: 123 }), null)
  assert.equal(
    catalogProject({ toolkit: 'sentry', organization: '../fixture', projectId: '123' }),
    null,
  )
  const row = {
    id: 'fixture',
    toolkit: 'sentry',
    serviceName: 'Sentry',
    displayName: 'Fixture',
    status: 'active',
  }

  assert.equal(parseCatalogConnections({ version: 1, connections: [row] })?.[0]?.project, undefined)
  assert.equal(
    parseCatalogConnections({ version: 1, connections: [{ ...row, project: 'pending' }] })?.[0]
      ?.project,
    'pending',
  )
  const fixture = {
    ...row,
    displayName: 'Composio 2',
    number: 2,
    project: 'bound',
  }

  assert.deepEqual(parseCatalogConnections({ version: 1, connections: [fixture] }), [
    { ...fixture, displayName: 'Mexerica Plugins 2', name: null },
  ])
})

import { expect, test } from 'bun:test'

import { catalogTool, resolveCatalogTool, searchCatalogTools } from './tool-search'

const entry = (server: string, tool: string, description = '') => ({
  server,
  tool,
  description,
  args: [],
})

test('ranks exact, identifier and description matches, breaking ties by qualified name', () => {
  const tools = [
    entry('Zulu', 'track', 'Track orders'),
    entry('Archive', 'order_history'),
    entry('Catalog', 'order'),
    entry('Orders', 'list'),
    entry('Order', 'zeta'),
    entry('Order', 'beta'),
    entry('Inventory', 'stock'),
  ]
  const result = searchCatalogTools(tools, '  OrDeR ')

  expect(result.catalogSize).toBe(7)
  expect(result.hits.map(({ name }) => name)).toEqual([
    'Catalog__order',
    'Order__beta',
    'Order__zeta',
    'Archive__order_history',
    'Orders__list',
    'Zulu__track',
  ])
  expect(searchCatalogTools([...tools].reverse(), 'order')).toEqual(result)
})

test('samples at most 24 hits and keeps all server names on an empty query', () => {
  const tools = Array.from({ length: 30 }, (_, i) =>
    entry(`Server${String(i).padStart(2, '0')}`, 'inspect'),
  ).reverse()
  const result = searchCatalogTools(tools, ' ')

  expect(result.catalogSize).toBe(30)
  expect(result.servers).toHaveLength(30)
  expect(result.servers[0]).toBe('Server00')
  expect(result.hits).toHaveLength(24)
  expect(result.hits.at(-1)?.name).toBe('Server23__inspect')
  expect(searchCatalogTools(tools, 'inspect', 99).hits).toHaveLength(24)
  expect(searchCatalogTools(tools, undefined, 3).hits).toHaveLength(3)
  expect(searchCatalogTools(tools, undefined, 0).hits).toEqual([])
  expect(searchCatalogTools(tools, 'not-found').hits).toEqual([])
})

test('projects only short descriptions and property names, never the input schema itself', () => {
  const tool = catalogTool('Library', {
    name: 'lookup',
    description: `Books\u202E${'📚'.repeat(183)}`,
    inputSchema: {
      properties: { query: { description: 'private example text' }, region: { default: 'demo' } },
      required: ['query'],
    },
  })

  expect(tool).toEqual({
    server: 'Library',
    tool: 'lookup',
    description: `Books ${'📚'.repeat(174)}`,
    args: ['query', 'region'],
  })
  expect(catalogTool('Library', { name: 'bad\nname' })).toBeUndefined()
  expect(catalogTool('Library', { name: 'lookup', inputSchema: { properties: [] } })?.args).toEqual(
    [],
  )
})

test('does not index unsafe server names or expose invisible line separators', () => {
  const tool = catalogTool('Library', {
    name: 'lookup',
    description: 'Books\u2028and\u2029maps',
    inputSchema: { properties: { safe: {}, 'with\u2028separator': {} } },
  })

  expect(tool?.description).toBe('Books and maps')
  expect(tool?.args).toEqual(['safe'])
  expect(catalogTool('Untrusted Server', { name: 'lookup' })).toBeUndefined()
  expect(catalogTool('Library\u202e', { name: 'lookup' })).toBeUndefined()
  expect(searchCatalogTools([entry('Untrusted Server', 'lookup')]).hits).toEqual([])
  expect(resolveCatalogTool([entry('Untrusted Server', 'lookup')], 'lookup')).toBeUndefined()
})

test('discards metadata that echoes a known protected value before truncation', () => {
  const schema = { properties: { query: {}, 'fixture-private-value': {} } }
  const protectedValues = ['fixture-private-value']
  const tool = catalogTool(
    'Library',
    { name: 'lookup', description: `${'a'.repeat(175)}fixture-private-value`, inputSchema: schema },
    protectedValues,
  )

  expect(tool).toEqual({ server: 'Library', tool: 'lookup', description: '', args: ['query'] })
  expect(catalogTool('Library', { name: 'fixture-private-value' }, protectedValues)).toBeUndefined()
  expect(
    catalogTool(
      'Library',
      { name: 'lookup', description: Buffer.from('fixture-private-value').toString('base64') },
      protectedValues,
    )?.description,
  ).toBe('')
})

test('resolves exactly one qualified or short match and never chooses between collisions', () => {
  const archive = entry('Archive', 'read')
  const files = entry('Files', 'read')
  const inspect = entry('Inventory', 'inspect')
  const tools = [
    archive,
    files,
    inspect,
    entry('Files', 'FOCUS'),
    entry('files', 'focus'),
    entry('North__East', 'query'),
    entry('North', 'East__query'),
  ]

  expect(resolveCatalogTool(tools, '  FiLeS__READ  ')).toBe(files)
  expect(resolveCatalogTool(tools, 'INSPECT')).toBe(inspect)
  expect(resolveCatalogTool(tools, 'read')).toBeUndefined()
  expect(resolveCatalogTool(tools, 'Files__FOCUS')).toBeUndefined()
  expect(resolveCatalogTool(tools, 'North__East__query')).toBeUndefined()
  expect(resolveCatalogTool(tools, 'query')).toBeUndefined()
  expect(resolveCatalogTool(tools, 'missing')).toBeUndefined()
  expect(searchCatalogTools(tools).hits.map(({ name }) => name)).toEqual([
    'Archive__read',
    'Files__read',
    'Inventory__inspect',
  ])
})

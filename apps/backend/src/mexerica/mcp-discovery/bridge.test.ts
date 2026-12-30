import { expect, test } from 'bun:test'

import { config } from '@/config'

import { serveCatalogBridge } from './bridge'

import type { CatalogBridge } from './bridge'

const search = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'mcp_search' } }
const call = {
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'mcp_call', arguments: { tool: 'Library__lookup', arguments: { query: 'x' } } },
}
const entries = [{ server: 'Library', tool: 'lookup', description: 'Find a book', args: ['query'] }]
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

test('the catalog MCP surface advertises only the bridge and searches authorized metadata', async () => {
  const deps = {
    read: () => Promise.resolve(entries),
    call: () => Promise.reject(new Error('catalog listing must not dispatch')),
  }
  const listed = await serveCatalogBridge(encode({ ...search, method: 'tools/list' }), deps)

  expect(await listed.json()).toMatchObject({
    result: {
      tools: [{ name: 'mcp_search' }, { name: 'mcp_call' }],
    },
  })
  const found = await serveCatalogBridge(encode(search), deps)

  expect(await found.json()).toMatchObject({
    result: { structuredContent: { catalogSize: 1, hits: [{ name: 'Library__lookup' }] } },
  })
})

test('cannot invoke a tool outside the live catalog, or place a non-object in arguments', async () => {
  const deps = {
    read: () => Promise.resolve([]),
    call: () => {
      throw new Error('no dispatch expected')
    },
  }

  expect(await (await serveCatalogBridge(encode(call), deps)).json()).toMatchObject({
    result: { isError: true },
  })
  expect(
    await (
      await serveCatalogBridge(
        encode({
          ...call,
          params: { ...call.params, arguments: { tool: 'Library__lookup', arguments: [] } },
        }),
        { ...deps, read: () => Promise.resolve(entries) },
      )
    ).json(),
  ).toMatchObject({ result: { isError: true } })
})

test('approves only a resolved catalog target with the exact parsed argument object', async () => {
  const response = await serveCatalogBridge(encode(call), {
    read: () => Promise.resolve(entries),
    call: (target, args) =>
      Promise.resolve({
        content: [
          {
            type: 'text',
            text: JSON.stringify([target.tool, JSON.parse(new TextDecoder().decode(args))]),
          },
        ],
      }),
  })

  expect(await response.json()).toMatchObject({
    result: { content: [{ type: 'text', text: '["lookup",{"query":"x"}]' }] },
  })
})

test('rejects duplicate keys before resolution rather than accepting the last target or value', async () => {
  const raw = new TextEncoder().encode(
    '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"mcp_call","arguments":{"tool":"Library__lookup","arguments":{"query":"first","query":"last"}}}}',
  )
  const response = await serveCatalogBridge(raw, {
    read: () => {
      throw new Error('no lookup expected')
    },
    call: () => {
      throw new Error('no dispatch expected')
    },
  })

  expect(response.status).toBe(400)
})

test('disabling local views leaves catalog search and ordinary calls available', async () => {
  const enabled = config.byos.mexericaMcpCatalogResultViews
  const bridge: CatalogBridge = {
    read: () => Promise.resolve(entries),
    call: (_, __, view) => {
      expect(view).toBeUndefined()

      return Promise.resolve({ content: [{ type: 'text', text: 'ordinary response' }] })
    },
  }

  config.byos.mexericaMcpCatalogResultViews = false
  try {
    const list = await serveCatalogBridge(encode({ ...search, method: 'tools/list' }), bridge)
    const declaration = await list.json()

    expect(declaration).toMatchObject({
      result: { tools: [{ name: 'mcp_search' }, { name: 'mcp_call' }] },
    })
    expect(JSON.stringify(declaration)).not.toContain('resultRef')
    expect(JSON.stringify(declaration)).not.toContain('view')

    const withView = {
      ...call,
      params: {
        ...call.params,
        arguments: { ...call.params.arguments, view: { path: ['rows'] } },
      },
    }
    const response = await serveCatalogBridge(encode(withView), bridge)

    expect(await response.json()).toMatchObject({
      result: { content: [{ type: 'text', text: 'ordinary response' }] },
    })
  } finally {
    config.byos.mexericaMcpCatalogResultViews = enabled
  }
})

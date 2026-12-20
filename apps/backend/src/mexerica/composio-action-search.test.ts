import { expect, mock, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { createComposioActionRoutes } from './composio-action-routes'
import { createCatalogActions } from './composio-actions'
import { createComposioCatalog } from './composio-catalog'

import type { ComposioConnection } from './composio-connections'
import type { ConnectionEffect, ConnectionPolicy } from './connection-policy'

const selected = (...effects: ConnectionEffect[]): ConnectionPolicy => ({
  mode: 'selected',
  effects,
  revision: 1,
})
const all: ConnectionPolicy = { mode: 'all', effects: [], revision: 1 }
const tool = (slug: string, name: string, tags?: unknown) => ({
  slug,
  name,
  description: `${name} in the connected workspace.`,
  toolkit: { slug: 'notion' },
  no_auth: false,
  input_parameters: { type: 'object', properties: { pageId: { type: 'string' } } },
  tags,
})

function setup(
  items: ReturnType<typeof tool>[],
  overrides: Partial<ComposioConnection> = {},
  nextCursor?: string,
) {
  const connection: ComposioConnection = {
    _id: new ObjectId('1'.repeat(24)),
    teamId: 'team',
    userId: 'member',
    space: 'personal',
    toolkit: 'notion',
    serviceName: 'Notion',
    composioUserId: 'user',
    composioAccountId: 'account',
    authConfigId: 'config',
    identity: 'Docs',
    status: 'active',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  }
  const service = {
    slug: 'notion',
    name: 'Notion',
    type: 'native',
    auth_schemes: ['OAUTH2'],
    meta: { description: 'Docs', logo: '', categories: [] },
  }
  const request = mock((_method: string, path: string) =>
    Promise.resolve(
      path.startsWith('/toolkits?') ? { items: [service] } : { items, next_cursor: nextCursor },
    ),
  )
  const catalog = createComposioCatalog(request)
  let policy = all
  const dependencies = {
    ...createCatalogActions(),
    rateLimit: () => Promise.resolve(),
    reachable: () => Promise.resolve(connection),
    reachableWithPolicy: () => Promise.resolve({ connection, policy }),
  }
  const app = new Hono()

  app.use('*', async (c, next) => {
    c.set('conversationAgent' as never, {} as never)
    await next()
  })
  app.route(
    '/teams/:teamId',
    createComposioActionRoutes(
      {
        mexericaComposioCatalog: true,
        mexericaConnectionNames: false,
        composio: { apiKey: 'fixture' },
      },
      {
        catalog,
        actions: dependencies,
        resolveBot: () =>
          Promise.resolve({
            teamId: connection.teamId,
            ownerUserId: 'member',
            botId: 'bot',
            stillAllowed: () => Promise.resolve(true),
          }),
      },
    ),
  )

  async function search(choice: ConnectionPolicy) {
    policy = choice
    const response = await app.request('/teams/team/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connection: connection._id.toHexString(), query: 'page' }),
    })

    expect(response.status).toBe(200)
    const body = await response.text()
    const { actions, warning } = JSON.parse(body) as {
      actions: { slug: string; description: string }[]
      warning?: string
    }

    return {
      actions,
      warning,
      bytes: Buffer.byteLength(body),
      slugs: actions.map((item) => item.slug),
    }
  }

  return { search, request, catalog }
}

test('the execute route returns a safe localized diagnosis instead of raw failed action output', async () => {
  const base = createCatalogActions()
  const id = new ObjectId()
  const app = new Hono()
  const connection = {
    _id: id,
    teamId: 'team',
    userId: 'member',
    toolkit: 'notion',
    serviceName: 'Notion',
    createdAt: new Date(0),
    updatedAt: new Date(0),
  } as ComposioConnection
  const execute = mock(async () => ({
    connection,
    action: { slug: 'NOTION_SEARCH', name: 'Search', toolkit: { slug: 'notion' } },
    effects: ['read'] as ConnectionEffect[],
    result: { successful: false, error: 'private-marker', data: { value: 'private-marker' } },
  }))

  app.use('*', async (c, next) => {
    c.set('conversationAgent' as never, {} as never)
    await next()
  })
  app.route(
    '/teams/:teamId',
    createComposioActionRoutes(
      {
        mexericaComposioCatalog: true,
        mexericaConnectionNames: false,
        composio: { apiKey: 'fixture' },
      },
      {
        actions: { ...base, execute },
        resolveBot: async () => ({
          teamId: 'team',
          ownerUserId: 'member',
          botId: 'bot',
          stillAllowed: async () => true,
        }),
      },
    ),
  )
  const response = await app.request('/teams/team/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept-Language': 'pt-BR' },
    body: JSON.stringify({ connection: id.toHexString(), action: 'NOTION_SEARCH' }),
  })
  const body = await response.text()

  expect(JSON.parse(body)).toMatchObject({
    successful: false,
    data: null,
    connectorDiagnostic: {
      appName: 'Notion',
      provider: 'mexerica_plugins',
      category: 'outcome_unknown',
      userMessage: expect.stringContaining('Confira o resultado'),
    },
  })
  expect(body).not.toContain('private-marker')
  expect(execute).toHaveBeenCalledTimes(1)
})

test('one cached page serves different selections before the ten-result cap, with a smaller read-only response', async () => {
  const { search, request, catalog } = setup([
    tool('NOTION_CREATE_PAGE', 'Create page', ['createHint']),
    tool('NOTION_EDIT_PAGE', 'Edit page', ['updateHint']),
    tool('NOTION_ARCHIVE_PAGE', 'Archive page', ['destructiveHint']),
    tool('NOTION_SEARCH', 'Search pages', ['readOnlyHint']),
    tool('NOTION_DELETE_BLOCK', 'Delete block', ['destructiveHint']),
    tool('NOTION_GET_BLOCK', 'Get block'),
    tool('NOTION_SYNC_PAGE', 'Create or edit page', ['createHint', 'updateHint']),
    tool('NOTION_LIST', 'List pages', ['readOnlyHint', 'updateHint']),
    tool('NOTION_APPEND', 'Append block', ['createHint']),
    tool('NOTION_COMMENT', 'Add comment', ['createHint']),
    tool('NOTION_LIST_COMMENTS', 'List comments', ['readOnlyHint']),
  ])
  const unrestricted = await search(all)
  const reads = await search(selected('read'))

  expect(unrestricted.actions).toHaveLength(10)
  expect(unrestricted.slugs).toContain('NOTION_GET_BLOCK')
  expect(reads.slugs).toEqual(['NOTION_SEARCH', 'NOTION_LIST_COMMENTS'])
  expect(reads.bytes).toBeLessThan(unrestricted.bytes)
  expect(reads.warning).toBeUndefined()
  expect(Object.keys(reads.actions[0]!)).toEqual(['slug', 'name', 'description'])
  expect((await search(selected('edit'))).slugs).toEqual(['NOTION_EDIT_PAGE'])
  expect((await search(selected('create', 'edit'))).slugs).toContain('NOTION_SYNC_PAGE')
  expect((await search(selected('delete'))).slugs).toEqual([
    'NOTION_ARCHIVE_PAGE',
    'NOTION_DELETE_BLOCK',
  ])
  expect((await search(selected())).actions).toEqual([])
  const page = await catalog.listActions('notion', { q: 'page' })

  expect(JSON.stringify(page)).not.toContain('readOnlyHint')
  expect(request).toHaveBeenCalledTimes(2)
})

test('unclassified matches explain the empty selection while unrestricted discovery still works', async () => {
  const { search } = setup([
    { ...tool('NOTION_SEARCH', 'Search pages'), description: 'x'.repeat(400) },
    tool('NOTION_PAGE', 'Page', 'readOnlyHint'),
  ])
  const reads = await search(selected('read'))

  expect(reads.actions).toEqual([])
  expect(reads.warning).toBe('Some matches could not be classified for the selected permissions.')
  const unrestricted = await search(all)

  expect(unrestricted.actions).toHaveLength(2)
  expect(unrestricted.actions[0]!.description).toHaveLength(300)
  expect(unrestricted.warning).toBeUndefined()
  expect((await setup([]).search(selected('read'))).warning).toBeUndefined()
})

test('a read-like name does not override the provider hints', async () => {
  const { search } = setup([tool('NOTION_GET_PAGE', 'Get page', ['updateHint'])])
  const reads = await search(selected('read'))

  expect(reads.actions).toEqual([])
  expect(reads.warning).toBeUndefined()
  expect((await search(selected('edit'))).slugs).toEqual(['NOTION_GET_PAGE'])
})

test('a filtered first page suggests a narrower search without exposing matches or fetching another page', async () => {
  const { search, request } = setup(
    [tool('NOTION_UPDATE_PAGE', 'Edit page', ['updateHint'])],
    {},
    'cGFnZToy',
  )
  const reads = await search(selected('read'))
  const hint = 'Allowed actions may appear on later pages. Refine your search.'

  expect(reads.actions).toEqual([])
  expect(reads.warning).toBe(hint)
  expect((await search(selected('edit'))).warning).toBeUndefined()
  expect((await search(selected())).warning).toBeUndefined()
  expect((await search(all)).warning).toBeUndefined()
  expect(request).toHaveBeenCalledTimes(2)
  const unknown = setup([tool('NOTION_PAGE', 'Page')], {}, 'cGFnZToy')

  expect((await unknown.search(selected('read'))).warning).toBe(
    `Some matches could not be classified for the selected permissions. ${hint}`,
  )
  expect((await setup([], {}, 'cGFnZToy').search(selected('read'))).warning).toBeUndefined()
})

test('restricted connections only advertise their built-in read action with read access', async () => {
  const { search, request } = setup([], {
    toolkit: 'sentry',
    projectCandidate: true,
    projectBinding: {
      revision: '1',
      project: { toolkit: 'sentry', organization: 'example', projectId: '1' },
    },
  })

  expect((await search(selected('read'))).slugs).toEqual(['SENTRY_ACCESS_PROJECT_INFORMATION'])
  expect((await search(selected('edit'))).actions).toEqual([])
  expect((await search(all)).slugs).toEqual(['SENTRY_ACCESS_PROJECT_INFORMATION'])
  expect(request).not.toHaveBeenCalled()
})

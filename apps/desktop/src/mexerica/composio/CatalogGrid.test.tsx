import assert from 'node:assert/strict'

import { QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { IntegrationPlatformRow } from '../../views/cloud/team-home-bind'
import type { CatalogCapabilities, CatalogConnection, CatalogPage } from './contract'

const calls: { name: string; args: unknown[] }[] = []
let role: string | undefined = 'MEMBER'
let caps: CatalogCapabilities = { catalog: true, connections: true }
let showSetup: boolean | undefined
let filter = ''
let rows: IntegrationPlatformRow[] = []

const page: CatalogPage = {
  items: [
    {
      slug: 'notion',
      name: 'Notion',
      description: 'Notion is a workspace.',
      logoUrl: null,
      authState: 'composio_managed',
    },
    {
      slug: 'googlesheets',
      name: 'Google Sheets',
      description: 'Google Sheets is a spreadsheet app.',
      logoUrl: null,
      authState: 'composio_managed',
    },
    {
      slug: 'hubspot',
      name: 'HubSpot',
      description: 'HubSpot is a CRM.',
      logoUrl: null,
      authState: 'composio_managed',
    },
    {
      slug: 'acmeapp',
      name: 'Acme App',
      description: 'Acme App is a tool.',
      logoUrl: 'https://logos.example.com/acme.png',
      authState: 'composio_managed',
    },
    {
      slug: 'chirp',
      name: 'Chirp',
      description: 'Chirp is a social network.',
      logoUrl: null,
      authState: 'composio_managed',
      category: 'social',
    },
    {
      slug: 'someservice',
      name: 'Some Service',
      description: 'Some Service needs a key.',
      logoUrl: null,
      authState: 'needs_setup',
    },
  ],
  nextCursor: null,
}
const connection = (id: string, displayName: string): CatalogConnection => ({
  id,
  toolkit: 'googlesheets',
  serviceName: 'Google Sheets',
  status: 'active',
  displayName,
  name: displayName,
  number: null,
})
const connections = [connection('c1', 'Work'), connection('c2', 'Home')]

const record =
  (name: string, reply?: unknown) =>
  async (...args: unknown[]) => {
    calls.push({ name, args })

    return reply
  }

mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => role }))
mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (...args: unknown[]) => calls.push({ name: 'toast', args }),
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: () => {},
  },
}))

const known: Record<string, unknown> = {
  atlasCatalogCapabilities: async () => caps,
  atlasCatalogServices: record('services', page),
  atlasCatalogConnections: record('connections', connections),
  atlasStartCatalogConnection: record('start', { url: '' }),
  atlasListPersonalCredentials: async () => [],
  atlasWaitingCatalogConnections: async () => [],
  onCatalogConnectionDeepLink: () => () => {},
  onOfficialMcpDeepLink: () => () => {},
  onGoogleCalendarDeepLink: () => () => {},
  onGoogleCalendarAgentDeepLink: () => () => {},
  onTodoistDeepLink: () => () => {},
  onPersonalInboxDeepLink: () => () => {},
}
const windowApi = new Proxy(known, {
  get: (target, key: string) => target[key] ?? (async () => null),
})

const { ConnectorBrowse, ConnectorDetailPage, connectorPage, useCatalogGrid } =
  await import('./catalog-grid')
const { queryClient } = await import('../../lib/query/client')
const { AVAILABLE_CATALOG } = await import('../../views/addIntegrationCatalog')

const native: string[] = []

function Grid() {
  const grid = useCatalogGrid({
    teamId: 'team',
    filter,
    catalog: AVAILABLE_CATALOG,
    rows,
    showSetup,
  })
  const sentry = AVAILABLE_CATALOG.flatMap(({ items }) => items).find(({ key }) => key === 'sentry')
  const openSentry = grid.enabled && sentry && grid.activate(sentry, null, () => {})

  if (grid.native && !native.includes(grid.native.key)) native.push(grid.native.key)

  return createElement(
    'div',
    { 'data-searching': grid.searching },
    openSentry && createElement('button', { onClick: openSentry }, 'Native Sentry'),
    grid
      .searchProps(() => {})
      .extra.map(({ key, name, status }) =>
        createElement('p', { key, 'data-suggestion': key, 'data-status': status }, name),
      ),
    grid.enabled &&
      (connectorPage(grid)
        ? createElement(ConnectorDetailPage, { grid })
        : createElement(ConnectorBrowse, {
            grid,
            sections: grid.categories([]).map(({ id, title }) => ({ id, title, cards: [] })),
            empty: null,
          })),
  )
}

function Harness() {
  return createElement(QueryClientProvider, { client: queryClient }, createElement(Grid))
}

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    localStorage: dom.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

async function render(saved?: Record<string, string>) {
  queryClient.clear()
  calls.length = 0
  const dom = setUpDom()

  for (const [key, value] of Object.entries(saved ?? {})) dom.localStorage.setItem(key, value)
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(Harness)))
  await settle()
  await settle()
  const click = async (label: string, within = 'button') => {
    const button = [...dom.document.querySelectorAll(within)].find((b) =>
      b.textContent?.includes(label),
    )

    assert.ok(button, label)
    await act(async () => {
      ;(button as unknown as HTMLElement).click()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
  }

  return {
    container,
    click,
    changeFilter: async (value: string) => {
      filter = value
      await act(() => root.render(createElement(Harness)))
    },
    unmount: () => act(() => root.unmount()),
  }
}

test('a server that does not announce the catalog shows nothing and lists no service', async () => {
  caps = { catalog: false, connections: false }
  const view = await render()

  assert.equal(view.container.textContent, '')
  assert.equal(view.container.querySelectorAll('section').length, 0)
  assert.equal(calls.filter(({ name }) => name === 'services').length, 0)
  await view.unmount()
})

test('a member sees the catalog in the grid, once per service, in their language', async () => {
  caps = { catalog: true, connections: true, mcpQueryProfiles: ['context7'] }
  role = 'MEMBER'
  const view = await render()
  const text = view.container.textContent ?? ''

  const section = (id: string) =>
    view.container.querySelector(`[data-category="${id}"]`)?.textContent ?? ''

  assert.ok(section('document').includes('Google Sheets'), 'Sheets sits in Docs & knowledge')
  assert.ok(section('document').includes('2 connections'))
  assert.ok(section('sales').includes('Sales & CRM'), 'HubSpot gets a sales category')
  assert.ok(section('sales').includes('HubSpot'))
  assert.ok(
    !text.includes('Find and update contacts, companies and deals.'),
    'what it does is on its page',
  )
  assert.ok(
    section('social').includes('Social media'),
    'the server filing makes a category of its own',
  )
  assert.ok(section('social').includes('Chirp'), 'a service sits where the server files it')
  assert.ok(!section('social').includes('Chirp is a social network.'))
  assert.ok(!section('social').includes('Social networks and posts.'), 'not the category line')
  assert.ok(text.includes('More services'), 'a service with no category falls to the rest')
  assert.ok(text.includes('Acme App'))
  assert.ok(!text.includes('Mexerica Plugins)'))
  assert.ok(!text.includes('Connects with sign-in'), 'no card says how it connects')
  assert.equal(
    view.container.querySelector('img')?.getAttribute('src'),
    'https://logos.example.com/acme.png',
  )
  assert.equal(view.container.querySelector('img')?.getAttribute('referrerpolicy'), 'no-referrer')
  assert.ok(!text.includes('Notion'), 'a service with a native card is not listed twice')
  assert.ok(!text.includes('is a CRM'), 'our own words win over the catalog description')
  assert.ok(!text.includes('Need setup by an administrator'))
  assert.ok(!text.includes('Some Service'))
  assert.ok(!text.includes('Setup guide'))
  assert.ok(!text.includes('Not available on this server'))
  assert.ok(!text.includes('Composio'))
  await view.unmount()
})

test('Connect on a service with no account starts its sign-in through Mexerica Plugins', async () => {
  caps = { catalog: true, connections: true }
  role = 'MEMBER'
  const view = await render()

  await view.click('HubSpot')
  assert.equal(calls.filter(({ name }) => name === 'start').length, 0, 'the card only opens')
  await view.click('Connect')
  assert.deepEqual(
    calls.filter(({ name }) => name === 'start').map(({ args }) => args.slice(0, 2)),
    [['team', 'hubspot']],
  )
  await view.unmount()
})

test('a connected service opens its accounts page with Connect another account', async () => {
  caps = { catalog: true, connections: true }
  role = 'MEMBER'
  const view = await render()

  await view.click('Google Sheets')
  const text = globalThis.document.body.textContent ?? ''

  assert.ok(text.includes('Work'))
  assert.ok(text.includes('Home'))
  assert.ok(text.includes('Connected accounts'))
  assert.ok(text.includes('Connect another account'))
  assert.equal(globalThis.document.querySelectorAll('[aria-label^="Disconnect "]').length, 2)
  assert.equal(calls.filter(({ name }) => name === 'start').length, 0)
  await view.unmount()
})

test('with the setup key on, an administrator gets the collapsed list of services that still need setup', async () => {
  caps = { catalog: true, connections: true, mcpQueryProfiles: ['context7'] }
  role = 'ADMINISTRATOR'
  showSetup = true
  const view = await render()

  showSetup = undefined

  assert.ok((view.container.textContent ?? '').includes('Need setup by an administrator ('))
  await view.click('Need setup by an administrator')
  const text = view.container.textContent ?? ''

  assert.ok(text.includes('Some Service'))
  assert.ok(text.includes('Setup guide'))
  await view.unmount()
})

test('an administrator on a server without catalog connections gets no setup list', async () => {
  caps = { catalog: true, connections: false, mcpQueryProfiles: ['context7'] }
  role = 'ADMINISTRATOR'
  const view = await render()

  assert.ok(!(view.container.textContent ?? '').includes('Need setup by an administrator'))
  await view.unmount()
})

test('Sentry stays one native card whose detail offers the Mexerica Plugins read path', async () => {
  caps = { catalog: true, connections: true, projectConnectors: true }
  role = 'MEMBER'
  native.length = 0
  const view = await render()

  const sections = [...view.container.querySelectorAll('section')].map((el) => el.textContent)

  assert.ok(!sections.some((text) => text?.includes('Sentry')), 'no second Sentry card')
  assert.ok(!(view.container.textContent ?? '').includes('(read'))
  await view.click('Native Sentry')
  const text = globalThis.document.body.textContent ?? ''

  assert.ok(text.includes('Read information from one confirmed Sentry project.'))
  assert.ok(text.includes('Connect with Mexerica Plugins'))
  await view.click('Set up Sentry')
  assert.deepEqual(native, ['sentry'])
  await view.unmount()
})

test('with the setup key off, nothing that still needs setup shows in the grid or the search', async () => {
  caps = { catalog: true, connections: true, genericKeys: true }
  role = 'ADMINISTRATOR'
  const view = await render()
  const text = view.container.textContent ?? ''

  assert.ok(!text.includes('Need setup by an administrator'))
  assert.ok(!text.includes('Some Service'))
  assert.ok(!text.includes('PostHog'), 'no second PostHog card')
  assert.ok(!text.includes('Request setup'))
  assert.ok(!text.includes('Not available on this server'))
  await view.unmount()

  filter = 's'
  const search = await render()

  const suggested = [...search.container.querySelectorAll('[data-suggestion]')].map(
    (item) => item.textContent,
  )

  filter = ''
  assert.ok(suggested.length > 0)
  for (const name of ['Some Service', 'PostHog', 'Brave Search', 'Context7', 'Firecrawl'])
    assert.ok(!suggested.includes(name), name)
  await search.unmount()
})

test('with the setup key off, a read-only connector the server turned on still shows', async () => {
  caps = { catalog: true, connections: true, braveQuery: true, mcpQueryProfiles: ['context7'] }
  role = 'ADMINISTRATOR'
  const view = await render()
  const text = view.container.textContent ?? ''

  assert.ok(text.includes('Brave Search'))
  assert.ok(!text.includes('Need setup by an administrator'))
  assert.ok(!text.includes('Context7'))
  assert.ok(!text.includes('Setup guide'))
  await view.unmount()
})

test('Mintlify shows for everyone where the server announces it, and opens its guide', async () => {
  caps = { catalog: true, connections: true, mcpQueryProfiles: ['mintlify_search'] }
  role = 'MEMBER'
  const view = await render()
  const card = ({ container }: typeof view) =>
    container.querySelector('[data-category="research"]')?.textContent ?? ''

  assert.ok(card(view).includes('Mintlify'))
  assert.ok(!card(view).includes('Connected'))
  await view.click('Mintlify')
  const page = view.container.textContent ?? ''

  assert.equal(
    view.container.querySelector('code')?.textContent,
    'https://www.mintlify.com/docs/mcp',
  )
  assert.ok(page.includes('The search text goes to Mintlify.'))
  assert.equal(calls.filter(({ name }) => name === 'start').length, 0, 'no sign-in starts')
  await view.unmount()

  const added = (
    principal: string,
    mintlifySearch?: IntegrationPlatformRow['mintlifySearch'],
  ): IntegrationPlatformRow => ({
    key: 'mcp:1',
    provider: 'mcp',
    account: 'Docs',
    principal,
    mintlifySearch,
    status: 'MCP server',
    onAction: () => {},
  })

  for (const [address, state] of [
    ['https://mintlify.mintlify.app/docs/mcp', 'ready'],
    ['https://docs.example.org/mcp', undefined],
  ] as const) {
    rows = [added(address, state)]
    const again = await render()

    assert.equal(card(again).includes('Connected'), state === 'ready', address)
    await again.unmount()
  }
  rows = [added('https://www.mintlify.com/docs/mcp', 'header')]
  const refused = await render()

  assert.ok(!card(refused).includes('Connected'), 'a header keeps Agents out')
  await refused.click('Mintlify')
  assert.ok(refused.container.textContent?.includes('This address was added with a header'))
  await refused.unmount()
  rows = [added('https://www.mintlify.com/docs/mcp', 'ready')]
  const ready = await render()

  await ready.click('Mintlify')
  assert.equal(ready.container.querySelector('code'), null, 'nothing left to paste')
  assert.ok(ready.container.textContent?.includes('grant read access in Agent details'))
  await ready.unmount()
  rows = []
})

test('Mintlify stays hidden on a server that does not announce it', async () => {
  caps = { catalog: true, connections: true, mcpQueryProfiles: ['context7'] }
  role = 'ADMINISTRATOR'
  const view = await render()

  assert.ok(!(view.container.textContent ?? '').includes('Mintlify'))
  await view.unmount()
})

test('search filters the list on this computer at every letter and asks the server nothing', async () => {
  caps = { catalog: true, connections: true }
  role = 'MEMBER'
  const view = await render()
  const text = () => view.container.textContent ?? ''

  try {
    assert.match(text(), /Acme App/)
    calls.length = 0
    await view.changeFilter('hub')
    assert.match(text(), /HubSpot/)
    assert.doesNotMatch(text(), /Acme App/, 'the first letters already narrow the list')
    await view.changeFilter('work')
    assert.match(text(), /Google Sheets/, 'an account is found by its name')
    assert.doesNotMatch(text(), /HubSpot/)
    await view.changeFilter('nothing like it')
    assert.ok(view.container.querySelector('[role="status"]'), 'says nothing matches')
    await view.changeFilter('')
    assert.match(text(), /Acme App/)
    await settle()
    assert.deepEqual(
      calls.filter(({ name }) => name === 'services'),
      [],
    )
  } finally {
    filter = ''
    await view.unmount()
  }
})

const indexPage: CatalogPage = {
  items: [
    ...Array.from({ length: 8 }, (_, i) => ({
      slug: `social${String(i)}`,
      name: `Social ${String(i)}`,
      description: '',
      logoUrl: null,
      authState: 'composio_managed' as const,
      category: 'social',
    })),
    {
      slug: 'perplexityai',
      name: 'Perplexity AI',
      description: '',
      logoUrl: null,
      authState: 'composio_managed',
      category: 'ai',
    },
  ],
  nextCursor: null,
}

test('the tabs keep every service, the connected ones, or the ones shared with the team, each with its count', async () => {
  caps = { catalog: true, connections: true, teamConnections: true }
  role = 'MEMBER'
  filter = ''
  known.atlasTeamConnections = async () => [
    { ...connection('t1', 'Team'), toolkit: 'hubspot', serviceName: 'HubSpot', stopped: false },
    { ...connection('t2', 'Old'), toolkit: 'acmeapp', serviceName: 'Acme App', stopped: true },
  ]
  const view = await render()
  const tabs = () =>
    [...view.container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)
  const text = () => view.container.textContent ?? ''

  try {
    assert.deepEqual(tabs(), ['All4', 'Connected2', 'Shared1'])
    assert.ok(text().includes('HubSpot') && text().includes('Acme App'))
    assert.ok(text().includes('Shared with the team · Team'), 'a shared one is not "Only me"')
    assert.ok(!text().includes('Only me · Team'))

    await view.click('Connected2', '[role="tab"]')
    assert.ok(text().includes('Google Sheets') && text().includes('HubSpot'))
    assert.ok(!text().includes('Acme App'), 'a stopped team connection does not count')

    await view.click('Shared1', '[role="tab"]')
    assert.ok(text().includes('HubSpot'))
    assert.ok(
      !text().includes('Google Sheets') && !text().includes('Acme App'),
      'a stopped one is not shared',
    )
    assert.ok(!text().includes('More services'), 'a category left empty by the tab is hidden')
  } finally {
    delete known.atlasTeamConnections
    await view.unmount()
  }
})

test('with the whole catalog kept by the server, it is read once and filtered by category chips with counts', async () => {
  caps = { catalog: true, connections: true, index: true }
  filter = ''
  known.atlasCatalogServices = record('services', indexPage)
  const view = await render()
  const chips = () =>
    [...view.container.querySelectorAll('[role="group"] button')].map((b) => b.textContent)

  const reads = calls.filter(({ name }) => name === 'services').map(({ args }) => args[0])

  assert.deepEqual(
    reads.filter((query) => (query as { all?: true }).all),
    [{ all: true, team: 'team' }],
  )
  assert.ok(
    reads.every((query) => (query as { q?: string }).q !== ''),
    'no page of the catalog is read',
  )
  assert.ok(chips().includes('All10'), chips().join(','))
  assert.ok(chips().includes('Docs & knowledge1'), 'a connected service counts in its category')
  assert.ok(chips().includes('Social media8'))
  assert.ok(chips().includes('AI & tools1'))
  const social = () => view.container.querySelector('[data-category="social"]')?.textContent ?? ''

  assert.ok(social().includes('Social 0') && social().includes('Social 7'), 'every one, at once')
  assert.ok(!(view.container.textContent ?? '').includes('Show'), 'no "Show more" anywhere')
  assert.equal(
    view.container.querySelectorAll('[data-category="social"] [data-source="plugins"]').length,
    8,
    'every card says where it comes from',
  )
  assert.ok(
    view.container.querySelector('[data-category="ai"]')?.textContent?.includes('Perplexity AI'),
  )

  await view.click('Social media', '[role="group"] button')
  assert.ok(social().includes('Social 0') && social().includes('Social 7'))
  assert.equal(view.container.querySelector('[data-category="ai"]'), null, 'only the picked one')
  assert.ok(chips().includes('Social media8'), 'the count is the same once picked')

  await view.changeFilter('social 3')
  await settle()
  assert.ok(social().includes('Social 3') && !social().includes('Social 4'), 'search within it')
  await view.changeFilter('perplex')
  await settle()
  assert.equal(
    view.container.querySelector('[data-category="ai"]'),
    null,
    'stays in the picked one',
  )
  assert.ok(view.container.querySelector('[role="status"]'), 'says nothing is left there')
  assert.ok(chips().includes('Social media0'), 'the picked chip stays, with what is left')
  await view.changeFilter('')
  await settle()

  await view.click('All', '[role="group"] button')
  assert.ok(view.container.querySelector('[data-category="ai"]'))

  await view.changeFilter('perplex')
  await settle()
  assert.equal(
    calls.filter(
      ({ name, args }) => name === 'services' && (args[0] as { q?: string }).q === 'perplex',
    ).length,
    0,
    'search stays local',
  )
  assert.equal(view.container.querySelector('[data-category="social"]'), null)
  assert.ok(view.container.textContent?.includes('Perplexity AI'))
  filter = ''
  await view.unmount()
})

test('a server without the whole list is read to its last page before the grid counts it', async () => {
  caps = { catalog: true, connections: true }
  filter = ''
  const pages: Record<string, CatalogPage> = {
    '': { items: indexPage.items.slice(0, 3), nextCursor: 'two' },
    two: { items: indexPage.items.slice(3, 6), nextCursor: 'three' },
    three: { items: indexPage.items.slice(6), nextCursor: null },
  }

  known.atlasCatalogServices = async (query: { q?: string; cursor?: string }) => {
    calls.push({ name: 'services', args: [query] })

    return query.q ? { items: [], nextCursor: null } : pages[query.cursor ?? '']
  }
  const view = await render()
  const chips = () =>
    [...view.container.querySelectorAll('[role="group"] button')].map((b) => b.textContent)
  const social = () => view.container.querySelector('[data-category="social"]')?.textContent ?? ''

  try {
    assert.deepEqual(
      calls
        .filter(({ name, args }) => name === 'services' && !(args[0] as { q?: string }).q)
        .map(({ args }) => (args[0] as { cursor?: string }).cursor),
      [undefined, 'two', 'three'],
    )
    assert.ok(chips().includes('Social media8'), chips().join(','))
    assert.ok(social().includes('Social 0') && social().includes('Social 7'))
    assert.ok(!(view.container.textContent ?? '').includes('Show more'))
  } finally {
    known.atlasCatalogServices = record('services', page)
    await view.unmount()
  }
})

test('the last catalog list this computer saw shows before the server answers, and the new one is saved', async () => {
  caps = { catalog: true, connections: true, index: true }
  filter = ''
  let answer: (page: CatalogPage) => void = () => {}

  known.atlasCatalogServices = (...args: unknown[]) => {
    calls.push({ name: 'services', args })
    if (!(args[0] as { all?: true }).all) return Promise.resolve({ items: [], nextCursor: null })

    return new Promise<CatalogPage>((resolve) => {
      answer = resolve
    })
  }
  const view = await render({
    'mexerica.catalog-index.v1:team': JSON.stringify({
      items: indexPage.items.slice(8),
      savedAt: 1,
    }),
  })

  assert.ok(view.container.textContent?.includes('Perplexity AI'), 'saved list at once')
  await act(async () => {
    answer({ items: indexPage.items.slice(0, 1), nextCursor: null })
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  assert.ok(view.container.textContent?.includes('Social 0'))
  assert.ok(!view.container.textContent?.includes('Perplexity AI'))
  assert.match(globalThis.localStorage.getItem('mexerica.catalog-index.v1:team') ?? '', /social0/)
  known.atlasCatalogServices = record('services', page)
  await view.unmount()
})

test('a computer that knows this server lists its services before the server answers anything', async () => {
  const capabilities = known.atlasCatalogCapabilities

  filter = ''
  known.atlasCatalogCapabilities = () => new Promise(() => {})
  known.atlasCatalogServices = () => new Promise(() => {})
  const view = await render({
    'mexerica.catalog-caps.v1:team': JSON.stringify({ catalog: true, connections: true }),
    'mexerica.catalog-index.v1:team': JSON.stringify({ items: indexPage.items, savedAt: 1 }),
  })

  try {
    assert.ok(view.container.textContent?.includes('Perplexity AI'))
    assert.ok(view.container.textContent?.includes('Social 7'))
    assert.equal(view.container.querySelector('[data-skeleton]'), null)
  } finally {
    known.atlasCatalogCapabilities = capabilities
    known.atlasCatalogServices = record('services', page)
    await view.unmount()
  }
})

test('a server that stopped offering the catalog takes the saved list away once it answers', async () => {
  caps = { catalog: false, connections: false }
  filter = ''
  const saved = {
    'mexerica.catalog-caps.v1:team': JSON.stringify({ catalog: true, connections: true }),
    'mexerica.catalog-index.v1:team': JSON.stringify({ items: indexPage.items, savedAt: 1 }),
  }
  const view = await render(saved)

  assert.equal(view.container.textContent, '')
  assert.match(
    globalThis.localStorage.getItem('mexerica.catalog-caps.v1:team') ?? '',
    /"connections":false/,
  )
  await view.unmount()
})

const ACCOUNTS_FAILED = 'Your connected accounts could not be checked right now.'

test('until the accounts are read, nothing says a service is not connected', async () => {
  caps = { catalog: true, connections: true, teamConnections: true }
  filter = 'sheets'
  let answer = () => {}

  known.atlasTeamConnections = async () => []
  known.atlasCatalogConnections = () =>
    new Promise((resolve) => {
      answer = () => resolve(connections)
    })
  const view = await render()
  const text = () => view.container.textContent ?? ''
  const tabs = () =>
    [...view.container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)
  const status = () =>
    view.container.querySelector('[data-suggestion]')?.getAttribute('data-status')

  try {
    assert.deepEqual(tabs(), ['All1', 'Connected', 'Shared'])
    assert.equal(status(), null)
    await view.click('Connected', '[role="tab"]')
    assert.ok(view.container.querySelector('[data-skeleton]'))
    assert.ok(!text().includes('Nothing here yet') && !text().includes('No connectors match'))
    await act(async () => {
      answer()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    assert.deepEqual(tabs(), ['All1', 'Connected1', 'Shared0'])
    assert.equal(status(), 'Connected')
    assert.equal(view.container.querySelector('[data-skeleton]'), null)
    assert.ok(text().includes('2 connections'))
  } finally {
    known.atlasCatalogConnections = record('connections', connections)
    delete known.atlasTeamConnections
    filter = ''
    await view.unmount()
  }
})

test('accounts that could not be read say so, on the list and on the service', async () => {
  caps = { catalog: true, connections: true }
  filter = ''
  known.atlasCatalogConnections = () => Promise.reject(new Error('timeout'))
  const view = await render()
  const text = () => view.container.textContent ?? ''

  try {
    assert.ok(text().includes(ACCOUNTS_FAILED))
    assert.ok(text().includes('Google Sheets'), 'the services stay listed')
    assert.ok(!text().includes('Connected0'))
    await view.click('Google Sheets')
    assert.ok(text().includes(ACCOUNTS_FAILED))
    assert.ok(!text().includes('No account connected yet.'))
  } finally {
    known.atlasCatalogConnections = record('connections', connections)
    await view.unmount()
  }
})

test('without internet, or before this server answered, no total is given as certain', async () => {
  caps = { catalog: true, connections: true, teamConnections: true }
  filter = ''
  known.atlasTeamConnections = async () => []
  const capabilities = known.atlasCatalogCapabilities
  const saved = {
    'mexerica.catalog-caps.v1:team': JSON.stringify({ catalog: true, connections: true }),
  }

  known.atlasCatalogCapabilities = () => new Promise(() => {})
  let view = await render(saved)
  const tabs = () =>
    [...view.container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)

  assert.deepEqual(tabs().slice(1), ['Connected', 'Shared'])
  await view.unmount()
  known.atlasCatalogCapabilities = capabilities
  view = await render()

  try {
    assert.deepEqual(tabs().slice(1), ['Connected1', 'Shared0'])
    onlineManager.setOnline(false)
    await act(() => {
      void queryClient.invalidateQueries()
    })
    await settle()
    assert.ok(view.container.textContent?.includes(ACCOUNTS_FAILED))
    onlineManager.setOnline(true)
    await settle()
    assert.ok(!view.container.textContent?.includes(ACCOUNTS_FAILED))
  } finally {
    onlineManager.setOnline(true)
    delete known.atlasTeamConnections
    await view.unmount()
  }
})

test('Retry reads the accounts again, and an old answer never passes for the current one', async () => {
  caps = { catalog: true, connections: true }
  filter = ''
  const failing = () => Promise.reject(new Error('timeout'))
  const view = await render()
  const text = () => view.container.textContent ?? ''

  try {
    assert.ok(text().includes('2 connections') && !text().includes(ACCOUNTS_FAILED))
    known.atlasCatalogConnections = failing
    await act(() => queryClient.invalidateQueries())
    await settle()
    assert.ok(text().includes('2 connections') && text().includes(ACCOUNTS_FAILED))
    known.atlasCatalogConnections = record('connections', connections)
    await view.click('Retry')
    await settle()
    assert.ok(text().includes('2 connections') && !text().includes(ACCOUNTS_FAILED))
    await view.click('Google Sheets')
    known.atlasCatalogConnections = failing
    await act(() => queryClient.invalidateQueries())
    await settle()
    assert.ok(text().includes('Work') && text().includes(ACCOUNTS_FAILED), 'also on its page')
    known.atlasCatalogConnections = record('connections', connections)
    await view.click('Retry')
    await settle()
    assert.ok(text().includes('Work') && !text().includes(ACCOUNTS_FAILED))
  } finally {
    known.atlasCatalogConnections = record('connections', connections)
    await view.unmount()
  }
})

test("the project's own plugins come first, in a section of their own", async () => {
  caps = { catalog: true, connections: true, index: true }
  filter = ''
  known.atlasCatalogServices = record('services', {
    items: [
      ...indexPage.items,
      {
        slug: 'custom_pomar',
        name: 'Pomar Tools',
        description: '',
        logoUrl: null,
        authState: 'composio_managed',
        category: 'yours',
      },
    ],
    nextCursor: null,
  })
  const view = await render()
  const sections = [...view.container.querySelectorAll('[data-category]')].map((section) =>
    section.getAttribute('data-category'),
  )

  assert.equal(sections[0], 'yours')
  const own = view.container.querySelector('[data-category="yours"]')?.textContent ?? ''

  assert.ok(own.includes('Your plugins') && own.includes('Pomar Tools'))
  assert.ok(!own.includes('A plugin of your own.'), 'the card does not repeat its section')
  await view.click('Pomar Tools')
  await view.click('Connect')
  assert.deepEqual(
    calls.filter(({ name }) => name === 'start').map(({ args }) => args.slice(0, 2)),
    [['team', 'custom_pomar']],
  )
  known.atlasCatalogServices = record('services', page)
  await view.unmount()
})

test('the end of the list offers a connector of one’s own, once', async () => {
  caps = { catalog: true, connections: true }
  filter = ''
  const added: string[] = []
  const { queryClient: client } = await import('../../lib/query/client')
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  client.clear()
  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  function Own() {
    const grid = useCatalogGrid({
      teamId: 'team',
      filter,
      catalog: AVAILABLE_CATALOG,
      rows: [],
      onAdd: () => {},
      onOpen: () => {},
    })

    return createElement(ConnectorBrowse, {
      grid,
      sections: [],
      query: '',
      onAddOwn: () => added.push('mcp'),
    })
  }

  await act(() => root.render(createElement(QueryClientProvider, { client }, createElement(Own))))
  await settle()
  const links = [...container.querySelectorAll('button')].filter((b) =>
    b.textContent?.includes('Add your own MCP server'),
  )

  assert.equal(links.length, 1)
  await act(async () => {
    ;(links[0] as unknown as HTMLElement).click()
  })
  assert.deepEqual(added, ['mcp'])
  await act(() => root.unmount())
})

test('with our own Todoist on the server, its card replaces the one from Mexerica Plugins', async () => {
  caps = { catalog: true, connections: true, mcpQueryProfiles: ['context7'] }
  role = 'MEMBER'
  page.items.push({
    slug: 'todoist',
    name: 'Todoist',
    description: 'Todoist is a to-do app.',
    logoUrl: null,
    authState: 'composio_managed',
  })
  known.mexericaTodoistList = async () => ({
    available: true,
    bots: null,
    sync: { available: true, account: null, lists: [], link: null },
  })
  const cards = (container: { querySelectorAll: (selector: string) => ArrayLike<unknown> }) =>
    Array.from(
      container.querySelectorAll('[aria-label="Open Todoist"]') as ArrayLike<Element>,
      (card) => card.querySelector('[data-source]')?.textContent,
    )
  const view = await render()

  assert.deepEqual(cards(view.container), ['Mexerica Native'])
  await view.unmount()

  // An account connected only through Mexerica Plugins counts on our card, which the search offers.
  connections.push({ ...connection('t1', 'Ana'), toolkit: 'todoist', serviceName: 'Todoist' })
  const plugin = await render()
  const card = plugin.container.querySelector('[data-category="project-management"]')

  assert.ok(card?.textContent?.includes('Connected'), card?.textContent ?? 'no card')
  await plugin.changeFilter('todoist')
  const suggested = [...plugin.container.querySelectorAll('[data-suggestion]')]

  assert.equal(suggested.filter((each) => each.textContent === 'Todoist').length, 1)
  assert.equal(suggested[0]?.getAttribute('data-suggestion'), 'mexerica-todoist')
  await plugin.changeFilter('')
  await plugin.unmount()
  connections.pop()
  delete known.mexericaTodoistList
  const older = await render()

  assert.deepEqual(cards(older.container), ['Mexerica Plugins'], 'an older server')
  await older.unmount()
  page.items.pop()
})

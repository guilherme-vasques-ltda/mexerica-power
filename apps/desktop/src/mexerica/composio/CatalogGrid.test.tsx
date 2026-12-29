import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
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
      .extra.map(({ key, name }) => createElement('p', { key, 'data-suggestion': key }, name)),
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
  assert.ok(!text.includes('Contacts, deals and marketing.'), 'what it does is on its page')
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

  filter = 'some'
  const search = await render()

  await waitForSearch()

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

async function waitForSearch() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150))
  })
  await settle()
}

test('rapid search sends only the settled term and does not present stale service cards', async () => {
  caps = { catalog: true, connections: true }
  role = 'MEMBER'
  const previous = known.atlasCatalogServices
  const target = 'Acme beyond the first page'

  known.atlasCatalogServices = async (query: { q: string }) => {
    calls.push({ name: 'services', args: [query] })
    if (query.q === 'acme buried') {
      return { items: [{ ...page.items[3], name: target }], nextCursor: null }
    }
    if (query.q === 'failure') throw new Error('synthetic timeout')

    return page
  }
  const view = await render()
  const requests = () =>
    calls.filter(({ name }) => name === 'services').map(({ args }) => (args[0] as { q: string }).q)

  try {
    assert.match(view.container.textContent ?? '', /Acme App/)
    calls.length = 0
    await view.changeFilter('ac')
    await view.changeFilter('acme')
    await view.changeFilter('acme buried')
    assert.deepEqual(requests(), [])
    assert.equal(view.container.firstElementChild?.getAttribute('data-searching'), 'true')
    assert.doesNotMatch(view.container.textContent ?? '', /Acme App/)

    await waitForSearch()
    assert.deepEqual(requests(), ['acme buried'])
    assert.match(view.container.textContent ?? '', new RegExp(target))

    await view.changeFilter('failure')
    await waitForSearch()
    assert.equal(view.container.firstElementChild?.getAttribute('data-searching'), 'false')
    assert.doesNotMatch(view.container.textContent ?? '', new RegExp(target))

    await view.changeFilter('')
    assert.match(view.container.textContent ?? '', /Acme App/)
  } finally {
    filter = ''
    known.atlasCatalogServices = previous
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

test('a paging server sends the counts at once and the cards a page at a time, as the list scrolls', async () => {
  caps = { catalog: true, connections: true, pages: true }
  filter = ''
  const catalog = [
    ...Array.from({ length: 85 }, (_, i) => ({
      slug: `social${String(i).padStart(2, '0')}`,
      name: `Social ${String(i).padStart(2, '0')}`,
      description: '',
      logoUrl: null,
      authState: 'composio_managed' as const,
      category: 'social',
    })),
    ...indexPage.items.slice(8),
  ]
  const reads: { category?: string; cursor?: string; q?: string }[] = []
  let near = true

  known.atlasCatalogCounts = (async (query: { q?: string; only?: string[] }) => {
    calls.push({ name: 'counts', args: [query] })
    const list = catalog.filter(
      ({ slug }) => (!query.only || query.only.includes(slug)) && slug.includes(query.q ?? ''),
    )
    const categories: Record<string, number> = {}

    for (const { category } of list) categories[category] = (categories[category] ?? 0) + 1

    return { total: list.length, categories }
  }) as unknown
  known.atlasCatalogPage = async (query: { category?: string; cursor?: string; q?: string }) => {
    reads.push(query)
    const list = catalog.filter(
      ({ category, slug }) =>
        (!query.category || category === query.category) && slug.includes(query.q ?? ''),
    )
    const start = Number(query.cursor ?? 0)

    return {
      items: list.slice(start, start + 40),
      nextCursor: start + 40 < list.length ? String(start + 40) : null,
    }
  }
  const observers: (() => void)[] = []

  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    value: class {
      constructor(private readonly callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        observers.push(() => this.callback([{ isIntersecting: near }]))
        if (near) this.callback([{ isIntersecting: true }])
      }
      disconnect() {}
    },
  })
  near = false
  const view = await render()
  const chips = () =>
    [...view.container.querySelectorAll('[role="group"] button')].map((b) => b.textContent)
  const cards = () =>
    view.container.querySelectorAll('[data-category] [aria-label^="Open "]').length

  try {
    assert.ok(
      !calls.some(
        ({ name, args: [query] }) => name === 'services' && (query as { all?: true }).all,
      ),
      'the whole list is never read',
    )
    assert.ok(chips().includes('Social media85'), chips().join(','))
    assert.ok(chips().includes('AI & tools1'))
    assert.equal(cards(), 40, 'one page until the list scrolls near its end')
    assert.ok(view.container.querySelector('[data-skeleton]'), 'placeholders for the rest')
    assert.ok(!(view.container.textContent ?? '').includes('Show more'))

    near = true
    await act(async () => {
      for (const fire of observers.splice(0)) fire()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    await settle()
    await settle()
    assert.deepEqual(
      reads.map(({ category, cursor }) => [category, cursor]),
      [
        [undefined, undefined],
        [undefined, '40'],
        [undefined, '80'],
      ],
    )
    assert.equal(cards(), 86)
    assert.equal(view.container.querySelector('[data-skeleton]'), null)

    await view.click('AI & tools', '[role="group"] button')
    await settle()
    assert.deepEqual(reads.at(-1), { ...reads.at(-1), category: 'ai' })
    assert.ok(view.container.textContent?.includes('Perplexity AI'))
    const before = reads.length

    await view.click('All', '[role="group"] button')
    await settle()
    assert.equal(reads.length, before, 'a list already read comes from the cache')
    assert.equal(cards(), 86)
  } finally {
    delete known.atlasCatalogCounts
    delete known.atlasCatalogPage
    Reflect.deleteProperty(globalThis, 'IntersectionObserver')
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

test('with the preview, the first look reads each category’s first few in one answer and offers the rest', async () => {
  caps = { catalog: true, connections: true, pages: true, preview: true }
  filter = ''
  const catalog = [
    ...Array.from({ length: 30 }, (_, i) => ({
      slug: `social${String(i).padStart(2, '0')}`,
      name: `Social ${String(i).padStart(2, '0')}`,
      description: '',
      logoUrl: null,
      authState: 'composio_managed' as const,
      category: 'social',
    })),
    { ...indexPage.items[8], slug: 'hubspot', name: 'HubSpot', category: 'sales' },
    ...indexPage.items.slice(8),
  ]
  const reads: { category?: string; cursor?: string; per?: number; only?: readonly string[] }[] = []

  known.atlasCatalogCounts = (async () => ({
    total: catalog.length,
    categories: { social: 30, sales: 1, ai: 1 },
  })) as unknown
  known.atlasCatalogPage = async (query: (typeof reads)[number]) => {
    reads.push(query)
    if (query.only) {
      return { items: catalog.filter(({ slug }) => query.only?.includes(slug)), nextCursor: null }
    }
    if (query.per) {
      const taken: Record<string, number> = {}

      return {
        items: catalog.filter(({ category }) => {
          taken[category] = (taken[category] ?? 0) + 1

          return taken[category] <= (query.per ?? 0)
        }),
        nextCursor: null,
      }
    }
    const list = catalog.filter(({ category }) => category === query.category)
    const start = Number(query.cursor ?? 0)

    return {
      items: list.slice(start, start + 40),
      nextCursor: start + 40 < list.length ? String(start + 40) : null,
    }
  }
  const view = await render()
  const social = () => view.container.querySelector('[data-category="social"]')?.textContent ?? ''
  const popular = () => view.container.querySelector('[data-category="popular"]')?.textContent ?? ''

  try {
    assert.deepEqual(
      reads.map(({ per, category, cursor }) => [per, category, cursor]),
      [
        [8, undefined, undefined],
        [undefined, undefined, undefined],
      ],
      'one preview answer and one popular list, and no page of the whole catalog',
    )
    assert.ok(reads[1].only?.includes('hubspot'))
    assert.ok(popular().includes('Popular') && popular().includes('HubSpot'), popular())
    assert.ok(social().includes('Social 07') && !social().includes('Social 08'), 'eight at first')
    assert.ok(social().includes('See all (30)'), social())
    assert.ok(
      !view.container.querySelector('[data-category="ai"]')?.textContent?.includes('See all'),
    )

    await view.click('See all (30)')
    await settle()
    assert.deepEqual(reads.at(-1), { ...reads.at(-1), category: 'social' })
    assert.ok(social().includes('Social 29'), 'the whole category once picked')
    assert.ok(!social().includes('See all'))
    assert.equal(view.container.querySelector('[data-category="popular"]'), null)

    await view.click('All', '[role="group"] button')
    await settle()
    await view.changeFilter('social 2')
    await settle()
    await settle()
    assert.equal(view.container.querySelector('[data-category="popular"]'), null, 'not in a search')
    assert.ok(!social().includes('See all'), 'a search lists every match')
  } finally {
    delete known.atlasCatalogCounts
    delete known.atlasCatalogPage
    filter = ''
    await view.unmount()
  }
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
  await waitForSearch()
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

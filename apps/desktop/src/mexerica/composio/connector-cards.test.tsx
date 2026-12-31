// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { CategorySlot } from '../catalog-hub/category-slot'
import { catalogOverview } from './catalog-overview'

import type { CatalogConnection } from './contract'
import type { CatalogGridState } from './use-catalog-grid'
import type { OfficialMcpProvider } from '../../../shared/mexerica/official-mcp'
import type { PersonalCredential } from '../../types'
import type { IntegrationPlatformRow } from '../../views/cloud/team-home-bind'

/** The Connectors page over fictional data: every card's mark, its click and the duplicates. */
const calls: string[] = []
let official: OfficialMcpProvider[] = []
let connections: CatalogConnection[] = []
let shared: CatalogConnection[] = []
let credentials: PersonalCredential[] = []
let rows: IntegrationPlatformRow[] = []
let calendars: unknown = null
let calendly: unknown = null
let googleClient = { clientId: null as string | null, composio: true, directOAuth: false }

const service = (slug: string, name: string, category: string) => ({
  slug,
  name,
  description: `${name} actions for agents.`,
  logoUrl: null,
  authState: 'composio_managed' as const,
  category,
})
const services = [
  service('calendly', 'Calendly', 'meetings'),
  service('canva', 'Canva', 'design'),
  service('confluence', 'Confluence', 'document'),
  service('gmail', 'Gmail', 'messaging'),
  service('googlesheets', 'Google Sheets', 'document'),
  service('grafana', 'Grafana', 'observability'),
  service('higgsfield', 'Higgsfield', 'media'),
  service('hubspot', 'HubSpot', 'sales'),
  service('trello', 'Trello', 'project-management'),
  service('whatsapp', 'WhatsApp', 'messaging'),
]
const account = (toolkit: string, serviceName: string): CatalogConnection => ({
  id: `${toolkit}-1`,
  toolkit,
  serviceName,
  status: 'active',
  displayName: 'Conta de teste',
  name: 'Conta de teste',
  number: null,
})
const higgsfield: OfficialMcpProvider = {
  id: 'higgsfield',
  name: 'Higgsfield',
  available: true,
  broadOnly: false,
}

mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => 'MEMBER' }))
mock.module('../../components/ui/toast', () => ({
  toast: { error: () => {}, apiError: () => {}, success: () => {} },
}))

const started =
  (name: string) =>
  async (..._args: unknown[]) => {
    calls.push(name)

    return { url: '', authorizeUrl: '' }
  }
const known: Record<string, unknown> = {
  atlasCatalogCapabilities: async () => ({
    catalog: true,
    connections: true,
    teamConnections: true,
  }),
  atlasCatalogServices: async (query: { q?: string }) => ({
    items: services.filter(({ slug }) => !query.q || slug.includes(query.q)),
    nextCursor: null,
  }),
  atlasCatalogConnections: async () => connections,
  atlasTeamConnections: async () => shared,
  atlasStartCatalogConnection: started('plugins'),
  atlasStartPersonalCredential: started('personal'),
  mexericaStartOfficialMcp: started('official'),
  appOpenExternal: started('browser'),
  atlasListPersonalCredentials: async () => credentials,
  atlasGetTeamGoogleClient: async () => googleClient,
  atlasListTeamConnectors: async () => ({ sharing: {} }),
  atlasListTeams: async () => [],
  mexericaOfficialMcpList: async () => official,
  mexericaGoogleCalendarList: async () => calendars,
  mexericaCalendlyList: async () => calendly,
}
const windowApi = new Proxy(known, {
  get: (target, key: string) =>
    key in target
      ? target[key]
      : key.startsWith('on')
        ? () => () => {}
        : async () => (key.startsWith('atlas') && /(?:list|List|s)$/u.test(key) ? [] : null),
})

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    navigator: dom.navigator,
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

setUpDom()

const { IntegrationCatalog } = await import('../../views/cloud/team-home-table')
const { queryClient } = await import('../../lib/query/client')
const { ConnectorDetailPage } = await import('./ConnectorDetailPage')
const { noteNativeNotReady, resetNativeReadiness } = await import('../native-readiness')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60))
  })

async function render(data: {
  desktop?: boolean
  /** The cards this computer remembers as connected. */
  places?: string[]
  filter?: string
  official?: OfficialMcpProvider[]
  connections?: CatalogConnection[]
  shared?: CatalogConnection[]
  credentials?: PersonalCredential[]
  rows?: IntegrationPlatformRow[]
  calendars?: unknown
  calendly?: unknown
}) {
  calendars = data.calendars ?? null
  calendly = data.calendly ?? null
  official = data.official ?? []
  connections = data.connections ?? []
  shared = data.shared ?? []
  credentials = data.credentials ?? []
  rows = data.rows ?? []
  queryClient.clear()
  calls.length = 0
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  if (data.places)
    dom.localStorage.setItem('mexerica.catalog-places.v1:team', JSON.stringify(data.places))
  const slot = dom.document.createElement('aside')

  dom.document.body.append(slot, container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          CategorySlot.Provider,
          { value: data.desktop ? (slot as unknown as HTMLDivElement) : undefined },
          createElement(IntegrationCatalog, {
            teamId: 'team',
            rows,
            visibleRows: rows,
            githubInstallations: [],
            loading: false,
            filter: data.filter ?? '',
            onFilterChange: () => {},
            onAdd: (key: string) => calls.push(`add:${key}`),
            onOpen: () => calls.push('open'),
            onOpenSettingsSection: () => {},
          }),
        ),
      ),
    ),
  )
  await settle()
  await settle()
  await settle()

  const all = () => [
    ...dom.document.querySelectorAll('[data-category]:not([data-category="popular"])'),
  ]
  /** The cards under one name, outside the popular row: each is its one button and its mark. */
  const cards = (name: string) =>
    all()
      .flatMap((section) => [...section.querySelectorAll('button[aria-label]')])
      .filter((button) => button.getAttribute('aria-label')?.endsWith(` ${name}`))
  const marks = (name: string) =>
    cards(name).map((button) => button.querySelector('[data-source]')?.textContent ?? null)

  const button = (found: (text: string) => boolean) =>
    [...dom.document.querySelectorAll('button')].find((each) => found(each.textContent ?? ''))

  return {
    dom,
    button,
    cards,
    marks,
    text: () => dom.document.body.textContent ?? '',
    click: async (element: unknown) => {
      assert.ok(element)
      await act(async () => {
        ;(element as HTMLElement).click()
      })
      await settle()
    },
    unmount: () => act(() => root.unmount()),
  }
}

test('each card says where it comes from, with one control and no button of its own', async () => {
  const view = await render({ official: [higgsfield] })

  assert.deepEqual(view.marks('Grafana'), ['Mexerica Native'])
  assert.deepEqual(view.marks('Higgsfield'), ['Mexerica Native'])
  // The existing Canva card opens the plugin account too.
  assert.deepEqual(view.marks('Canva'), ['Mexerica Plugins'])
  assert.deepEqual(view.marks('Trello'), ['Mexerica Plugins'])
  assert.deepEqual(view.marks('GitLab'), ['Mexerica Native'])
  assert.deepEqual(view.marks('HubSpot'), ['Mexerica Plugins'])
  assert.deepEqual(view.marks('WhatsApp'), ['Mexerica Plugins'])
  assert.deepEqual(view.marks('Gmail'), ['Mexerica Plugins'])
  assert.deepEqual(view.marks('Outlook'), ['Mexerica Plugins'])
  const [button] = view.cards('HubSpot')
  const described = button?.getAttribute('aria-describedby') ?? ''

  assert.equal(view.dom.document.getElementById(described)?.textContent, 'Mexerica Plugins')
  const card = button?.closest('.group')

  assert.equal(card?.querySelectorAll('button').length, 1)
  assert.ok(!card?.textContent?.includes('Manage'))
  await view.unmount()
})

test('a click on a card with no account opens a page and starts nothing', async () => {
  for (const name of ['HubSpot', 'Gmail', 'Outlook', 'Higgsfield']) {
    const view = await render({ official: [higgsfield] })

    await view.click(view.cards(name)[0])
    assert.deepEqual(calls, [], name)
    assert.equal(view.cards('HubSpot').length, 0, `${name} leaves the list`)
    await view.unmount()
  }
})

test('a Google account is Mexerica’s own only with the team’s own OAuth client', async () => {
  const credentials = [
    { id: 'g1', provider: 'gmail', login: 'ana@example.com', teamId: 'team', available: true },
  ] as PersonalCredential[]

  for (const [client, mark] of [
    [{ clientId: 'x.apps.googleusercontent.com', composio: true, directOAuth: true }, 'Native'],
    [{ clientId: null, composio: true, directOAuth: false }, 'Plugins'],
  ] as const) {
    googleClient = client
    const view = await render({ credentials })

    assert.deepEqual(view.marks('Gmail'), [`Mexerica ${mark}`])
    await view.unmount()
  }
})

test('a server added by address takes no mark', async () => {
  const view = await render({
    rows: [
      {
        key: 'mcp:estoque',
        provider: 'mcp',
        account: 'estoque',
        principal: 'https://mcp.example.com/mcp',
        lastSyncAt: null,
        status: 'connected',
      },
    ] as IntegrationPlatformRow[],
  })

  assert.deepEqual(view.marks('estoque'), [null])
  await view.unmount()
})

test('a native card that is not offered leaves the Mexerica Plugins one in place', async () => {
  for (const unoffered of [[], [{ ...higgsfield, available: false }]]) {
    const view = await render({ official: unoffered })
    const marks = view.marks('Higgsfield')

    assert.equal(marks.filter((mark) => mark === 'Mexerica Plugins').length, 1)
    await view.unmount()
  }
})

test('a Mexerica Plugins account shows on the native card and is managed from it', async () => {
  for (const [slug, name] of [
    ['higgsfield', 'Higgsfield'],
    ['grafana', 'Grafana'],
  ] as const) {
    const view = await render({ official: [higgsfield], connections: [account(slug, name)] })

    assert.deepEqual(view.marks(name), ['Mexerica Native'], 'one card only')
    const card = view.cards(name)[0]?.closest('.group')

    assert.ok(card?.textContent?.includes('Only me · Conta de teste'))
    await view.click([...view.dom.document.querySelectorAll('[role="tab"]')][1])
    assert.equal(view.cards(name).length, 1, 'counted as connected')
    await view.click(view.cards(name)[0])
    assert.ok(view.text().includes('Conta de teste'))
    // The official page has its own way in beside the account; the other natives lead to theirs.
    if (slug === 'higgsfield') assert.ok(view.button((text) => text === 'Connect'))
    else assert.ok(view.text().includes(`Set up ${name}`))
    assert.deepEqual(calls, [])
    await view.unmount()
  }
})

test('a team account shared through Mexerica Plugins keeps the native card under Shared', async () => {
  const view = await render({
    official: [higgsfield],
    shared: [account('higgsfield', 'Higgsfield')],
  })

  await view.click([...view.dom.document.querySelectorAll('[role="tab"]')][2])
  assert.deepEqual(view.marks('Higgsfield'), ['Mexerica Native'])
  await view.unmount()
})

// Trello's official connector is one this app may not draw yet: the rule is on what the server sends.
const trello = (available: boolean) =>
  ({
    id: 'trello',
    name: 'Trello',
    available,
    broadOnly: false,
  }) as unknown as OfficialMcpProvider
const trelloBinding = {
  key: 'trello:1',
  provider: 'trello',
  integrationId: '1',
  label: 'Quadro de teste',
} as unknown as IntegrationPlatformRow

test('an offered official Trello takes the Mexerica Plugins card out of the grid', async () => {
  const view = await render({ official: [trello(true)], rows: [trelloBinding] })

  assert.ok(!view.marks('Trello').includes('Mexerica Plugins'))

  // The older connection stays within reach, without bringing the card back.
  await view.click(view.button((text) => text.startsWith('Shared')))
  await view.click(view.button((text) => text === 'Manage connections'))
  await view.click(view.button((text) => text.startsWith('Trello')))
  assert.ok(calls.includes('open'))
  await view.unmount()
})

test('an official Trello keeps the catalog one away where the older card cannot connect', async () => {
  noteNativeNotReady('trello_not_configured')
  const view = await render({ official: [trello(true)] })

  assert.ok(!view.marks('Trello').includes('Mexerica Plugins'))
  await view.unmount()
  resetNativeReadiness()
})

test('without the official one on offer, Trello stays through Mexerica Plugins', async () => {
  for (const official of [[], [trello(false)]]) {
    const view = await render({ official })

    assert.ok(view.marks('Trello').includes('Mexerica Plugins'))
    await view.unmount()
  }
})

test('a team account through Mexerica Plugins alone still opens the native card', async () => {
  const view = await render({ shared: [account('grafana', 'Grafana')] })

  await view.click(view.cards('Grafana')[0])
  assert.deepEqual(calls, [], 'the card opens its page')
  await view.click(view.button((text) => text === 'Connect'))
  assert.ok(calls.includes('add:grafana'), calls.join())
  await view.unmount()
})

test('an official connector the server stopped offering leaves the catalog card in place', async () => {
  const off: OfficialMcpProvider = {
    ...higgsfield,
    available: false,
    connection: {
      provider: 'higgsfield',
      status: 'active',
      scopes: [],
      botIds: [],
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  }
  const view = await render({ official: [off] })

  assert.ok(view.marks('Higgsfield').includes('Mexerica Plugins'))
  await view.unmount()
})

const ownCalendars = {
  google: { available: true },
  feeds: { available: true },
  accounts: [],
  feedList: [{ id: 'feed-1', name: 'Agenda de teste' }],
}
const calendlyState = (available: boolean) => ({ available, scopes: [], accounts: [] })

test('Calendly stays through Mexerica Plugins while the native one is turned off', async () => {
  for (const [available, expected] of [
    [false, ['Mexerica Plugins']],
    [true, []],
  ] as const) {
    const view = await render({ calendars: ownCalendars, calendly: calendlyState(available) })

    assert.deepEqual(view.marks('Calendly'), expected)
    await view.unmount()
  }
})

test('a team Calendly through Mexerica Plugins keeps Calendars under Shared', async () => {
  const view = await render({
    calendars: ownCalendars,
    calendly: calendlyState(true),
    shared: [account('calendly', 'Calendly')],
  })

  await view.click(view.button((text) => text.startsWith('Shared')))
  assert.equal(view.cards('Calendars').length, 1)
  await view.unmount()
})

test('Calendly accounts through Mexerica Plugins are listed on its own page', async () => {
  connections = [account('calendly', 'Calendly')]
  calendly = calendlyState(true)
  queryClient.clear()
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const grid = {
    teamId: 'team',
    enabled: true,
    caps: { catalog: true, connections: true },
    official: { detail: null },
    detail: null,
    otto: { open: false },
    todoist: { open: false },
    inbox: { open: false },
    boxAccounts: { open: false },
    mintlify: { open: false },
    agendas: { teamId: 'team', calendly: true },
  } as unknown as CatalogGridState

  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(ConnectorDetailPage, { grid }),
      ),
    ),
  )
  await settle()
  await settle()

  assert.ok(dom.document.body.textContent?.includes('Conta de teste'))
  await act(() => root.unmount())
})

test('Sheets has one card and preserves the existing Plugins account without starting login', async () => {
  const name = 'Google Sheets'
  const id = 'googlesheets'
  const connections = [account(id, name)]
  const previous = await render({ connections })

  assert.deepEqual(previous.marks(name), ['Mexerica Plugins'])
  await previous.unmount()
  const fresh = await render({ official: [{ ...higgsfield, id, name }] })

  await fresh.click(fresh.cards(name)[0])
  assert.ok(fresh.text().includes('Mexerica Plugins'))
  assert.deepEqual(calls, [])
  await fresh.unmount()
  const view = await render({ connections, official: [{ ...higgsfield, id, name }] })

  assert.deepEqual(view.marks(name), ['Mexerica Native'])
  await view.click(view.cards(name)[0])
  assert.ok(view.text().includes('Conta de teste'))
  assert.deepEqual(calls, [])
  await view.unmount()
})

const TWICE = [
  ['basecamp', 'Basecamp', 'project-management'],
  ['bitbucket', 'Bitbucket Cloud', 'source-control'],
  ['cal', 'Cal.com', 'meetings'],
  ['mailchimp', 'Mailchimp', 'sales'],
  ['monday', 'monday.com', 'project-management'],
] as const

async function withServices(items: typeof services, run: () => Promise<void>) {
  const read = known.atlasCatalogServices

  known.atlasCatalogServices = async () => ({ items, nextCursor: null })
  try {
    await run()
  } finally {
    known.atlasCatalogServices = read
  }
}

test('a service with an official connector and a Mexerica Plugins one has one card with both', async () => {
  for (const [id, name, category] of TWICE)
    await withServices([service(id, name, category)], async () => {
      const connector = { ...higgsfield, id, name, connections: [] }
      const none = await render({ official: [connector] })

      assert.deepEqual(none.marks(name), ['Mexerica Native'], name)
      await none.click(none.cards(name)[0])
      assert.ok(none.button((text) => text === 'Connect'))
      assert.ok(none.button((text) => text === 'Connect with Mexerica Plugins'))
      assert.deepEqual(calls, [])
      await none.click(none.button((text) => text === 'Connect with Mexerica Plugins'))
      assert.ok(calls.includes('plugins'), calls.join())
      await none.unmount()

      const both = await render({
        official: [
          {
            ...connector,
            connections: [
              {
                id: 'own',
                name: 'Conta oficial',
                provider: id,
                status: 'active',
                scopes: [],
                botIds: [],
                createdAt: '2026-12-01T00:00:00.000Z',
                updatedAt: '2026-12-01T00:00:00.000Z',
              },
            ],
          },
        ],
        connections: [account(id, name)],
      })

      assert.equal(both.cards(name).length, 1)
      await both.click(both.cards(name)[0])
      assert.ok(both.text().includes('Conta oficial'), name)
      assert.ok(both.text().includes('Conta de teste'), name)
      await both.unmount()

      const off = await render({ official: [{ ...connector, available: false }] })

      assert.deepEqual(off.marks(name), ['Mexerica Plugins'], `${name} is not offered`)
      await off.unmount()
    })
})

test('the Mexerica Plugins origin keeps an official card that also connects through it', async () => {
  const view = await render({
    official: [higgsfield, { ...higgsfield, id: 'googlesheets', name: 'Google Sheets' }],
  })

  await view.click(view.dom.document.querySelector('button[aria-label^="Filter by origin"]'))
  await view.click(
    [...view.dom.document.querySelectorAll('[role="menuitemradio"]')].find(
      (item) => item.textContent === 'Mexerica Plugins',
    ),
  )
  assert.equal(view.cards('Google Sheets').length, 1)
  assert.equal(view.cards('GitLab').length, 0)
  await view.unmount()
})

const MICROSOFT = [
  ['outlook', 'outlook', 'Outlook', 'messaging'],
  ['onedrive', 'one_drive', 'OneDrive', 'document'],
  ['microsoft-teams', 'microsoft_teams', 'Microsoft Teams', 'messaging'],
] as const

test('a Microsoft service has one card whose page connects it either way', async () => {
  for (const [provider, slug, name, category] of MICROSOFT)
    await withServices([service(slug, name, category)], async () => {
      const view = await render({})

      assert.equal(view.cards(name).length, 1)
      await view.click(view.cards(name)[0])
      assert.ok(view.button((text) => text === 'Connect'))
      await view.click(view.button((text) => text === 'Connect as a personal account'))
      assert.deepEqual(calls, [], 'choosing a way starts nothing')
      assert.ok(view.text().includes('Only me'), `${provider} opens its personal page`)
      await view.unmount()
    })
})

test('a Microsoft service lists its personal and Mexerica Plugins accounts on one page', async () => {
  const teams = known.atlasListTeams

  known.atlasListTeams = async () => [{ id: 'team', name: 'Pomar' }]
  try {
    for (const [provider, slug, name, category] of MICROSOFT)
      await withServices([service(slug, name, category)], async () => {
        const view = await render({
          connections: [account(slug, name)],
          credentials: [
            { id: 'm1', provider, login: 'ana@example.com', teamId: 'team', available: true },
          ] as PersonalCredential[],
        })

        const card = view.cards(name)[0]?.closest('.group')

        assert.equal(view.cards(name).length, 1)
        assert.ok(card?.textContent?.includes('2 connections'), card?.textContent)
        await view.click(view.cards(name)[0])
        await settle()
        assert.ok(view.text().includes('ana@example.com'), name)
        assert.ok(view.text().includes('Conta de teste'), name)
        await view.unmount()
      })
  } finally {
    known.atlasListTeams = teams
  }
})

test('Confluence stays through Mexerica Plugins until the official one is offered', async () => {
  const confluence = (available: boolean) =>
    ({
      id: 'confluence',
      name: 'Confluence',
      available,
      broadOnly: false,
    }) as unknown as OfficialMcpProvider

  for (const official of [[], [confluence(false)]]) {
    const view = await render({ official })

    assert.ok(view.marks('Confluence').includes('Mexerica Plugins'))
    await view.unmount()
  }
  const view = await render({ official: [confluence(true)] })

  assert.ok(!view.marks('Confluence').includes('Mexerica Plugins'))
  await view.unmount()
})

test('a connector’s own page lists every connection, its Skill, and starts nothing', async () => {
  const sentry = (key: string, account: string) => ({
    key,
    provider: 'sentry',
    account,
    principal: account,
    lastSyncAt: null,
    status: 'connected',
  })
  const view = await render({
    rows: [sentry('sentry:1', 'loja-a'), sentry('sentry:2', 'loja-b')] as IntegrationPlatformRow[],
  })

  await view.click(view.cards('Sentry')[0])
  assert.deepEqual(calls, [])
  assert.equal(view.dom.document.querySelector('[role="dialog"]'), null)
  for (const text of ['loja-a', 'loja-b', 'Your Agents already have the “sentry” Skill'])
    assert.ok(view.text().includes(text), text)
  await view.click(view.dom.document.querySelector('[aria-label="Manage loja-b"]'))
  assert.deepEqual(calls, ['open'])
  await view.unmount()
})

test('the origin filter follows each card’s mark and can be cleared', async () => {
  const view = await render({ official: [higgsfield] })
  const filter = () =>
    view.dom.document.querySelector<HTMLElement>('button[aria-label^="Filter by origin"]' as never)
  const choose = async (role: string, name: string) => {
    await view.click(filter())
    await view.click(
      [...view.dom.document.querySelectorAll(`[role="${role}"]`)].find(
        (item) => item.textContent === name,
      ),
    )
  }

  await choose('menuitemradio', 'Mexerica Native')
  assert.ok(filter()?.querySelector('[data-filtered]'), 'a dot says the filter is on')
  assert.deepEqual(view.marks('Grafana'), ['Mexerica Native'])
  assert.deepEqual(view.marks('HubSpot'), [])
  assert.deepEqual(view.marks('Trello'), [])

  await choose('menuitemradio', 'Mexerica Plugins')
  assert.deepEqual(view.marks('Grafana'), [])
  assert.deepEqual(view.marks('HubSpot'), ['Mexerica Plugins'])

  await choose('menuitem', 'Clear filter')
  assert.equal(filter()?.querySelector('[data-filtered]'), null)
  assert.deepEqual(view.marks('Grafana'), ['Mexerica Native'])
  await view.unmount()
})

test('a list that could not be read says so, keeps the rest and can be read again', async () => {
  const read = known.mexericaOfficialMcpList
  const notice = 'Some connectors could not be checked right now.'

  known.mexericaOfficialMcpList = async () => {
    throw new Error('offline')
  }
  const view = await render({ official: [higgsfield] })

  try {
    for (let i = 0; i < 100 && !view.text().includes(notice); i += 1) await settle()
    assert.ok(view.text().includes(notice))
    assert.deepEqual(view.marks('Grafana'), ['Mexerica Native'])
    known.mexericaOfficialMcpList = read
    await view.click(view.button((text) => text === 'Retry'))
    await settle()
    assert.ok(!view.text().includes(notice))
    assert.ok(view.marks('Higgsfield').includes('Mexerica Native'))
  } finally {
    known.mexericaOfficialMcpList = read
    await view.unmount()
  }
})

test('Desktop puts categories in the catalog and opens a unique mixed-access service from grid or list', async () => {
  const view = await render({
    desktop: true,
    connections: [account('hubspot', 'HubSpot')],
    shared: [{ ...account('hubspot', 'HubSpot'), id: 'other' }],
  })
  const doc = view.dom.document
  const card = () => doc.querySelector('button[aria-label="Open HubSpot · Mexerica Plugins"]')

  assert.ok(doc.querySelector('aside [role="group"]'))
  assert.equal(doc.querySelectorAll('[aria-label^="Open HubSpot"]').length, 1)
  assert.equal(card()?.closest('[data-category]')?.getAttribute('data-category'), 'connected')
  assert.ok(card()?.textContent?.includes('My connections: 1 · Shared with the team: 1'))
  await view.click(doc.querySelectorAll('[role="tab"]')[2])
  assert.ok(card())
  await view.click(doc.querySelector('button[aria-label="List"]'))
  assert.ok(doc.querySelector('[data-layout="list"] [data-source="plugins"]'))
  await view.click(card())
  assert.deepEqual(calls, [])
  await view.unmount()
})

test('Desktop account search respects the team of a Google credential', async () => {
  const view = await render({
    desktop: true,
    filter: 'example.com',
    credentials: [
      { id: '1', teamId: 'team', provider: 'gmail', login: 'one@example.com', available: true },
      {
        id: '2',
        teamId: 'different',
        provider: 'google-drive',
        login: 'two@example.com',
        available: true,
      },
    ] as PersonalCredential[],
  })

  assert.ok(view.dom.document.querySelector('[aria-label^="Open Gmail"]'))
  assert.equal(view.dom.document.querySelector('[aria-label^="Open Google Drive"]'), null)
  await view.unmount()
})

test('Desktop counts what the list holds and keeps Outlook in one card', async () => {
  const read = known.atlasCatalogServices
  const items = [service('outlook', 'Outlook', 'messaging'), service('hubspot', 'HubSpot', 'sales')]

  known.atlasCatalogServices = async () => ({ items, nextCursor: null })
  const view = await render({
    desktop: true,
    calendars: ownCalendars,
    connections: [
      account('hubspot', 'HubSpot'),
      { ...account('hubspot', 'HubSpot'), id: 'second' },
    ],
  })

  try {
    const doc = view.dom.document
    const tab = doc.querySelectorAll('[role="tab"]')[1]

    assert.equal(tab.textContent, 'Connected2')
    assert.equal(doc.querySelectorAll('button[aria-label^="Open Outlook ·"]').length, 1)
    await view.click(tab)
    assert.equal(doc.querySelectorAll('[data-category] .catalog-card').length, 2)
    assert.ok(doc.querySelector('[aria-label^="Open Calendars"]'))
    assert.ok(doc.querySelector('[aria-label^="Open HubSpot"]'))
    assert.equal(doc.querySelector('[aria-label^="Open Outlook"]'), null)
    assert.deepEqual(calls, [])
  } finally {
    await view.unmount()
    known.atlasCatalogServices = read
  }
})

test('connected apps keep their places until the accounts arrive, and say nothing before', async () => {
  const read = known.atlasCatalogConnections
  let arrive = () => {}

  known.atlasCatalogConnections = () =>
    new Promise((resolve) => {
      arrive = () => resolve([account('hubspot', 'HubSpot'), account('whatsapp', 'WhatsApp')])
    })
  const view = await render({
    desktop: true,
    places: ['plugins-whatsapp', 'plugins-hubspot'],
  })
  const doc = view.dom.document
  const row = () => doc.querySelector('[data-category="connected"]')
  const places = () => [...(row()?.querySelectorAll('.catalog-card') ?? [])]

  try {
    assert.equal(places().length, 2)
    assert.ok(places().every((place) => place.hasAttribute('data-skeleton')))
    assert.ok(places().every((place) => place.getAttribute('aria-hidden') === 'true'))
    assert.equal(row()?.getAttribute('aria-busy'), 'true')
    assert.ok(!row()?.textContent?.includes('HubSpot'), 'a blank place names no service')
    assert.equal(doc.querySelectorAll('.catalog-hub-page .text-success').length, 0)
    assert.equal(doc.querySelector('button[aria-label^="Open HubSpot"]'), null)

    await act(async () => arrive())
    await settle()
    assert.deepEqual(
      places().map((place) => place.getAttribute('aria-label')),
      ['Open WhatsApp · Mexerica Plugins', 'Open HubSpot · Mexerica Plugins'],
    )
    assert.equal(row()?.getAttribute('aria-busy'), 'false')
  } finally {
    known.atlasCatalogConnections = read
    await view.unmount()
  }
})

test('a service that is no longer connected loses its place when the accounts arrive', async () => {
  const view = await render({
    desktop: true,
    places: ['plugins-hubspot'],
    connections: [account('whatsapp', 'WhatsApp')],
  })
  const row = view.dom.document.querySelector('[data-category="connected"]')

  assert.equal(row?.querySelectorAll('.catalog-card').length, 1)
  assert.ok(row?.textContent?.includes('WhatsApp'))
  assert.ok(view.dom.document.querySelector('button[aria-label^="Open HubSpot"]'))
  const saved = view.dom.localStorage.getItem('mexerica.catalog-places.v1:team')

  assert.deepEqual(JSON.parse(saved ?? ''), ['plugins-whatsapp'])
  assert.ok(!saved?.includes('Conta de teste'), 'no account name is kept')
  await view.unmount()
})

test('accounts that could not be read leave no blank place and do not change what is kept', async () => {
  const read = known.atlasCatalogConnections

  known.atlasCatalogConnections = async () => {
    throw new Error('refused')
  }
  const view = await render({ desktop: true, places: ['plugins-hubspot'] })

  try {
    for (let i = 0; i < 100 && !view.text().includes('could not be checked'); i += 1) await settle()
    assert.ok(view.text().includes('Your connected accounts could not be checked right now.'))
    const doc = view.dom.document

    assert.equal(doc.querySelector('[data-category="connected"] [data-skeleton]'), null)
    assert.ok(
      doc.querySelector('button[aria-label^="Open HubSpot"]'),
      'the service is within reach',
    )
    assert.equal(
      view.dom.localStorage.getItem('mexerica.catalog-places.v1:team'),
      JSON.stringify(['plugins-hubspot']),
    )
  } finally {
    known.atlasCatalogConnections = read
    await view.unmount()
  }
})

test('overview highlights six connected services once and keeps the seventh reachable', () => {
  const cards = ['gmail', 'slack', 'notion', 'github', 'linear', 'figma', 'hubspot', 'zoom'].map(
    (key, index) => ({
      key,
      name: key,
      source: 'native' as const,
      connected: index < 7,
      shared: false,
      node: null,
    }),
  )
  let opened = false
  const { apps, blocks, action } = catalogOverview(
    [...cards, cards[0]],
    7,
    () => {
      opened = true
    },
    'default',
  )

  assert.equal(apps.length, 6)
  assert.deepEqual(
    blocks.map((block) => [block.id, block.cards.map((card) => card.key)]),
    [
      ['popular', ['zoom']],
      ['more', ['hubspot']],
    ],
  )
  action?.onClick()
  assert.ok(opened)
})

test('Desktop reports a failed catalog read, keeps the rest and reads only it again', async () => {
  const read = known.atlasCatalogServices
  const notice = 'Some connectors could not be checked right now.'

  known.atlasCatalogServices = async () => {
    throw new Error('timeout')
  }
  const view = await render({ desktop: true, connections: [account('hubspot', 'HubSpot')] })
  const card = (name: string) => view.dom.document.querySelector(`[aria-label^="Open ${name}"]`)

  try {
    for (let i = 0; i < 100 && !view.text().includes(notice); i += 1) await settle()
    assert.ok(view.text().includes(notice))
    assert.ok(card('HubSpot'), 'a connected service keeps its card')
    assert.ok(card('Slack'), 'and so do the native ones')
    assert.equal(card('WhatsApp'), null)
    known.atlasCatalogServices = read
    await view.click(view.button((text) => text === 'Retry'))
    await settle()
    assert.ok(!view.text().includes(notice))
    assert.ok(card('WhatsApp'))
  } finally {
    known.atlasCatalogServices = read
    await view.unmount()
  }
})

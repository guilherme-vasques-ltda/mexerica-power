// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { createRoot } from 'react-dom/client'

import { catalogServices } from './services'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.toggle('dark', theme === 'dark')
document.documentElement.classList.toggle('light', theme === 'light')

type Query = {
  q?: string
  category?: string
  order: readonly string[]
  hide: readonly string[]
  only?: readonly string[]
  cursor?: string
  per?: number
}

const services = catalogServices()
const PAGE = 40
const stats = {
  requests: 0,
  bytes: 0,
  firstCardMs: null as number | null,
  settledMs: 0,
  startedAt: 0,
}

Object.assign(window, { __catalogStats: stats })

/** Every answer counted as the JSON a server would send. */
const sent = <T,>(body: T): Promise<T> => {
  stats.requests += 1
  stats.bytes += JSON.stringify(body).length

  return new Promise((done) =>
    setTimeout(() => {
      stats.settledMs = Math.round(performance.now() - stats.startedAt)
      done(body)
    }, 60),
  )
}

function view(query: Query) {
  const terms = (query.q ?? '').toLowerCase().split(/\s+/u).filter(Boolean)
  const hidden = new Set(query.hide)
  const only = query.only && new Set(query.only)
  const placed = new Set(query.order)

  return services
    .filter(
      (item) =>
        !hidden.has(item.slug) &&
        (!only || only.has(item.slug)) &&
        terms.every((term) => `${item.name} ${item.slug}`.toLowerCase().includes(term)),
    )
    .map((item) => ({
      item,
      place: item.category && placed.has(item.category) ? item.category : 'more',
    }))
}

function page(query: Query) {
  const rank = new Map([...query.order, 'more'].map((id, index) => [id, index]))
  const shown = view(query)
    .filter(({ place }) => query.category === undefined || place === query.category)
    .sort(
      (a, b) =>
        (rank.get(a.place) ?? rank.size) - (rank.get(b.place) ?? rank.size) ||
        a.item.name.localeCompare(b.item.name),
    )

  if (query.per && !query.category && params.get('server') !== 'old') {
    const taken: Record<string, number> = {}

    return {
      items: shown
        .filter(({ place }) => {
          taken[place] = (taken[place] ?? 0) + 1

          return taken[place] <= (query.per ?? 0)
        })
        .map(({ item }) => item),
      nextCursor: null,
    }
  }
  const start = Number(query.cursor ?? 0)

  return {
    items: shown.slice(start, start + PAGE).map(({ item }) => item),
    nextCursor: start + PAGE < shown.length ? String(start + PAGE) : null,
  }
}

function counts(query: Query) {
  const categories: Record<string, number> = {}
  const shown = view(query)

  for (const { place } of shown) categories[place] = (categories[place] ?? 0) + 1

  return { total: shown.length, categories }
}

const connections = [
  {
    id: 'c1',
    toolkit: 'gmail',
    serviceName: 'Gmail',
    status: 'active',
    displayName: 'ana@exemplo.com.br',
    name: null,
    number: 1,
  },
]

const known: Record<string, (...args: never[]) => unknown> = {
  atlasCatalogCapabilities: () =>
    Promise.resolve({
      catalog: true,
      connections: true,
      index: true,
      pages: true,
      ...(params.get('server') === 'old' ? {} : { preview: true }),
    }),
  atlasCatalogPage: (query: Query) => sent(page(query)),
  atlasCatalogCounts: (query: Query) => sent(counts(query)),
  atlasCatalogServices: (query: { q?: string; all?: true }) =>
    sent(
      query.all
        ? { items: services, nextCursor: null }
        : { items: services.filter(({ slug }) => slug === query.q), nextCursor: null },
    ),
  atlasCatalogConnections: () => Promise.resolve(connections),
  atlasListTeams: () => Promise.resolve([{ id: 'demo', name: 'Pomar', role: 'owner' }]),
  atlasListTeamConnectors: () => Promise.resolve({ sharing: {} }),
  atlasListPersonalCredentials: () => Promise.resolve([]),
  appOpenExternal: () => Promise.resolve(),
  mexericaGoogleCalendarList: () =>
    Promise.resolve({
      google: { available: true },
      feeds: { available: true },
      accounts: [],
      feedList: [],
    }),
  mexericaOfficialMcpList: () =>
    Promise.resolve(
      params.get('official') === 'off'
        ? ['titanos', 'helium10', 'junglescout'].map((id) => ({
            id,
            name: { titanos: 'Titanos', helium10: 'Helium 10', junglescout: 'Jungle Scout' }[id],
            available: false,
            broadOnly: id !== 'titanos',
          }))
        : null,
    ),
  agentListConversations: () =>
    Promise.resolve({
      conversations:
        params.get('otto') === 'accounts'
          ? [
              {
                sessionId: 'bot-redatora',
                title: 'Redatora',
                isOwner: true,
                avatar: '05-rembrandt',
                teamId: 'demo',
                userId: 'u1',
              },
              {
                sessionId: 'bot-social',
                title: 'Social Media',
                isOwner: true,
                avatar: '12-monet',
                teamId: 'demo',
                userId: 'u1',
              },
            ]
          : [],
      nextCursor: null,
    }),
  mexericaOttoList: () =>
    Promise.resolve(
      params.get('otto') === 'accounts'
        ? {
            available: true,
            maxAccounts: 10,
            accounts: [
              {
                id: 'otto-1',
                name: 'Otto',
                status: 'active',
                accountName: 'Ana Exemplo',
                accountEmail: 'ana@exemplo.com.br',
                networks: [
                  { network: 'x', status: 'active', name: 'Ana Exemplo', handle: 'ana_exemplo' },
                  {
                    network: 'linkedin',
                    status: 'expired',
                    name: 'Ana Exemplo',
                    handle: 'anaexemplo',
                  },
                  {
                    network: 'threads',
                    status: 'active',
                    name: 'Ana Exemplo',
                    handle: 'ana.exemplo',
                  },
                ],
                pages: [{ id: '1001', name: 'Pomar Doces' }],
                canPublish: true,
                botIds: ['bot-redatora'],
                createdAt: '2026-12-19T12:00:00.000Z',
              },
            ],
          }
        : { available: true, maxAccounts: 10, accounts: [] },
    ),
  changelogGetState: () => Promise.resolve({ kind: 'unavailable' }),
  updaterGetState: () => Promise.resolve({ kind: 'idle' }),
}

const fallback = (name: string) => () => Promise.resolve(/(?:list|List|s)$/u.test(name) ? [] : null)

const api = new Proxy(known, {
  get: (target, name: string) =>
    name in target ? target[name] : name.startsWith('on') ? () => () => {} : fallback(name),
})

Object.assign(window, { api })

const { queryClient } = await import('../../src/lib/query/client')
const { ConnectorHeaderContext } = await import('../../src/views/cloud/connector-header')
const { IntegrationCatalog } = await import('../../src/views/cloud/team-home-table')
const { ConnectorsPageLayout } = await import('../../src/mexerica/connectors/ConnectorsPage')
const { AppRail } = await import('../../src/mexerica/shell/AppRail')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const person = { id: 'u1', name: 'Ana Exemplo', email: 'ana@exemplo.com.br' }

export function Demo() {
  const [header, setHeader] = React.useState<{
    title: string
    back?: () => void
    manage?: () => void
  } | null>(null)
  const [filter, setFilter] = React.useState(params.get('q') ?? '')

  return (
    <div className="flex bg-appBg text-main" style={{ height: '100vh' }}>
      <AppRail
        tabs={{ page: 0, onPage: () => {}, counts: [2, 0, 0], panels: false }}
        stats={{
          teamId: 'demo',
          active: 'team.integrations',
          agentSessionId: null,
          onSelect: () => {},
        }}
        plugins={{ active: false, onOpen: () => {} }}
        connectors={{ open: true, onOpen: () => {} }}
        onOpenSettings={() => {}}
        onOpenUserSettings={() => {}}
        user={person as never}
        onLogout={() => {}}
      />
      <div className="workspace-content-surface flex min-h-0 min-w-0 flex-1 flex-col">
        <ConnectorsPageLayout
          subpage={header?.back ? header.title : null}
          onHome={() => header?.back?.()}
          onManage={header?.manage}
        >
          <ConnectorHeaderContext.Provider value={setHeader}>
            <IntegrationCatalog
              teamId="demo"
              rows={[]}
              visibleRows={[]}
              githubInstallations={[]}
              loading={false}
              filter={filter}
              onFilterChange={setFilter}
              onAdd={() => {}}
              onOpen={() => {}}
              onOpenSettingsSection={() => {}}
            />
          </ConnectorHeaderContext.Provider>
        </ConnectorsPageLayout>
      </div>
    </div>
  )
}

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
stats.startedAt = performance.now()
new MutationObserver((_, observer) => {
  if (document.querySelector('[data-category] button, [data-category] [role="button"]')) {
    stats.firstCardMs = Math.round(performance.now() - stats.startedAt)
    observer.disconnect()
  }
}).observe(document.body, { childList: true, subtree: true })
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <Demo />
  </QueryClientProvider>,
)

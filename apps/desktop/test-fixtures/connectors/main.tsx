// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { createRoot } from 'react-dom/client'

import { accountMocks } from './accounts'
import { boxAccountsMocks } from './box-accounts'
import { calendlyMocks } from './calendly'
import { githubAccountRuleMocks } from './github-account-rules'
import { linearMocks } from './linear'
import { bots, officialMocks } from './official'
import { ottoMocks } from './otto'
import { catalogServices } from './services'

import type { IntegrationPlatformRow } from '../../src/views/cloud/team-home-bind'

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

const SITE_ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0f766e"/><circle cx="16" cy="16" r="7" fill="#fff"/></svg>')}`

const mintlifySearch =
  (['header', 'address', 'off'] as const).find((state) => state === params.get('mintlify')) ??
  'ready'

/** Servers added by address: an official connector's, one whose site has an icon, and one without. */
const customRows: IntegrationPlatformRow[] = !params.has('mcp')
  ? []
  : [
      ['rankagents', 'https://rankagents.app/mcp'],
      ['estoque', 'https://mcp.estoque-exemplo.com.br/mcp'],
      ['interno', 'https://mcp.pomar.test/mcp'],
      ...(params.has('mintlify') ? [['mintlify', 'https://www.mintlify.com/docs/mcp']] : []),
    ].map(([account = '', principal = '']) => ({
      key: `mcp:${account}`,
      provider: 'mcp',
      account,
      principal,
      lastSyncAt: null,
      status: 'connected',
      ...(account === 'mintlify' ? { mintlifySearch } : {}),
    }))

const known: Record<string, (...args: never[]) => unknown> = {
  atlasCatalogCapabilities: () =>
    Promise.resolve({
      catalog: true,
      connections: true,
      index: true,
      pages: true,
      ...(params.has('mintlify') ? { mcpQueryProfiles: ['mintlify_search'] } : {}),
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
  atlasListTeams: () => Promise.resolve([{ id: 'demo', name: 'Pomar', role: 'owner' }]),
  atlasListTeamConnectors: () => Promise.resolve({ sharing: {} }),
  appOpenExternal: () => Promise.resolve(),
  agentListConversations: (_team: string, options: { scope?: string; kind?: string }) =>
    Promise.resolve({
      conversations: options.scope === 'mine' && !options.kind ? bots : [],
      nextCursor: null,
      hasMore: false,
    }),
  ...officialMocks(params),
  ...accountMocks,
  ...ottoMocks(params),
  ...calendlyMocks(params),
  ...linearMocks(params),
  ...githubAccountRuleMocks(params),
  ...boxAccountsMocks(params),
  mexericaMcpSiteIcon: (address: string) =>
    Promise.resolve(address.includes('exemplo') ? SITE_ICON : null),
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
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { ConnectorHeaderContext } = await import('../../src/views/cloud/connector-header')
const { IntegrationCatalog } = await import('../../src/views/cloud/team-home-table')
const { ConnectorsPageLayout } = await import('../../src/mexerica/connectors/ConnectorsPage')
const { AppRail } = await import('../../src/mexerica/shell/AppRail')
const { PersonalAccountManager } = await import('../../src/views/cloud/personal-account-manager')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const person = { id: 'u1', name: 'Ana Exemplo', email: 'ana@exemplo.com.br' }

export function Demo() {
  const [header, setHeader] = React.useState<{
    title: string
    back?: () => void
    manage?: () => void
    parent?: { title: string; back: () => void }
  } | null>(() => (params.get('github') ? { title: 'GitHub', back: () => {} } : null))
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
          parent={header?.parent}
          onHome={() => header?.back?.()}
          onManage={header?.manage}
        >
          <ConnectorHeaderContext.Provider value={setHeader}>
            {params.get('github') ? (
              <PersonalAccountManager
                teamId="demo"
                provider="github"
                onOpenTeamSettings={() => {}}
              />
            ) : (
              <IntegrationCatalog
                teamId="demo"
                rows={customRows}
                visibleRows={customRows}
                githubInstallations={[]}
                loading={false}
                filter={filter}
                onFilterChange={setFilter}
                onAdd={() => {}}
                onOpen={() => {}}
                onOpenSettingsSection={() => {}}
              />
            )}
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
    <ToastProvider>
      <CurrentUserContext.Provider value={person as never}>
        <Demo />
      </CurrentUserContext.Provider>
    </ToastProvider>
  </QueryClientProvider>,
)

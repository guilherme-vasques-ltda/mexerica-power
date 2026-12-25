// The Catalog tabs with made-up data: vite --config vite.catalog-hub-preview.config.mjs
import { QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { createRoot } from 'react-dom/client'

import { accountMocks } from '../connectors/accounts'
import { boxAccountsMocks } from '../connectors/box-accounts'
import { calendlyMocks } from '../connectors/calendly'
import { githubAccountRuleMocks } from '../connectors/github-account-rules'
import { linearMocks } from '../connectors/linear'
import { officialMocks } from '../connectors/official'
import { ottoMocks } from '../connectors/otto'
import { catalogServices } from '../connectors/services'
import { deviceAppsMocks } from '../device-apps/mocks'

import type { CatalogTab } from '../../src/mexerica/catalog-hub/tabs'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const lang = params.get('lang') ?? 'pt-BR'

localStorage.setItem('nuphos.locale', lang)
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)
if (lang === 'ur') document.documentElement.dir = 'rtl'
if (params.get('style') === 'classic')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')

const { listBotTemplates } = await import('../../electron/agent/bot-templates')
const person = { id: 'u1', name: 'Ana Exemplo', email: 'ana@example.invalid' }
const services = catalogServices().slice(0, 12)
const known: Record<string, unknown> = {
  ...officialMocks(params),
  ...accountMocks,
  ...ottoMocks(params),
  ...calendlyMocks(params),
  ...linearMocks(params),
  ...githubAccountRuleMocks(params),
  ...deviceAppsMocks(params),
  mexericaBoxAccountsList: () => Promise.resolve(null),
  ...boxAccountsMocks(params),
  atlasCatalogCapabilities: () =>
    Promise.resolve({
      catalog: true,
      connections: true,
      index: true,
      pages: true,
      preview: true,
      botAccess: params.get('server') !== 'old' || undefined,
    }),
  atlasCatalogPage: () => Promise.resolve({ items: services, nextCursor: null }),
  atlasCatalogServices: () => Promise.resolve({ items: services, nextCursor: null }),
  atlasCatalogCounts: () => Promise.resolve({ total: services.length, categories: {} }),
  atlasListTeams: () => Promise.resolve([{ id: 'demo', name: 'Pomar', role: 'owner' }]),
  atlasListTeamConnectors: () => Promise.resolve({ sharing: {} }),
  agentListBotTemplates: () =>
    params.get('bots') === 'error'
      ? Promise.reject(new Error('offline'))
      : Promise.resolve(listBotTemplates()),
  atlasListTeamMembers: () =>
    Promise.resolve([{ ...person, role: params.get('role') ?? 'ADMINISTRATOR' }]),
  changelogGetState: () => Promise.resolve({ kind: 'unavailable' }),
  updaterGetState: () => Promise.resolve({ kind: 'idle' }),
  mexericaPlugins: () =>
    Promise.resolve({ destinations: [], plans: [], providers: ['capy'], services: ['capy'] }),
  mexericaPluginCatalog: () => Promise.resolve(null),
  mexericaSkillsDiscoverCapabilities: () =>
    params.get('skills') === 'error'
      ? Promise.reject(new Error('offline'))
      : Promise.resolve(params.get('skills') === 'off' ? null : ['popular', 'design']),
  mexericaSkillsDiscoverSearch: () =>
    Promise.resolve([
      {
        id: 'demo/planilhas',
        name: 'planilhas',
        repo: 'exemplo-org/documentos',
        url: null,
        description: 'Lê e cria planilhas com fórmulas conferidas.',
        installs: 1200,
        stars: 40,
      },
    ]),
  mexericaSkillPackCapabilities: () =>
    params.get('skills') === 'error'
      ? Promise.reject(new Error('offline'))
      : Promise.resolve(params.get('skills') !== 'off'),
}
const fallback = (name: string) => () => Promise.resolve(/(?:list|List|s)$/u.test(name) ? [] : null)

Object.assign(window, {
  api: new Proxy(known, {
    get: (target, name: string) =>
      name in target ? target[name] : name.startsWith('on') ? () => () => {} : fallback(name),
  }),
})

const { queryClient } = await import('../../src/lib/query/client')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { AppRail } = await import('../../src/mexerica/shell/AppRail')
const { CatalogHub } = await import('../../src/mexerica/catalog-hub/CatalogHub')
const { ConnectorsPage } = await import('../../src/mexerica/connectors/ConnectorsPage')
const { ConnectorsPageHost } = await import('../../src/mexerica/connectors/host')
const { WorkspaceTabContext } = await import('../../src/hooks/useWorkspaceTab')
const { createWorkspaceTab } = await import('../../src/app/workspaceTabFactory')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

export function Demo() {
  const [active, setActive] = React.useState<CatalogTab>(
    (params.get('tab') as CatalogTab | null) ?? 'team.integrations',
  )
  const [tab, setTab] = React.useState(() => ({
    ...createWorkspaceTab('demo'),
    id: 'main',
    active,
  }))
  const ws = new Proxy(
    {
      tabs: [tab],
      updateTab: (_id: string, apply: (value: typeof tab) => typeof tab) => setTab(apply),
      currentTeam: { id: 'demo', role: 'ADMINISTRATOR' },
      connectorsRefreshKey: 0,
      slackBindRequested: false,
      accountsByTeam: {},
      githubInstallationsByTeam: {},
      gitlabBindingsByTeam: {},
      grafanaInstancesByTeam: {},
      databaseConnectionsByTeam: {},
    } as Record<string, unknown>,
    { get: (target, name: string) => (name in target ? target[name] : () => {}) },
  )

  return (
    <div className="flex bg-appBg text-main" style={{ height: '100vh' }}>
      <AppRail
        tabs={{ page: 0, onPage: () => {}, counts: [2, 0, 0], panels: false }}
        catalog={{ active: true, onOpen: () => setActive('team.integrations') }}
        onOpenUserSettings={() => {}}
        user={person as never}
        onLogout={() => {}}
      />
      <div className="workspace-content-surface flex min-h-0 min-w-0 flex-1 flex-col">
        <WorkspaceTabContext.Provider value={{ tabId: 'main', isActive: true } as never}>
          <ConnectorsPageHost.Provider value={{ ws: ws as never, user: person as never }}>
            <CatalogHub
              teamId="demo"
              userId="u1"
              active={active}
              connectors={<ConnectorsPage />}
              onSelect={setActive}
              onSelectPage={() => {}}
              onOpenConversation={() => {}}
              onManageSkills={() => {}}
            />
          </ConnectorsPageHost.Provider>
        </WorkspaceTabContext.Provider>
      </div>
    </div>
  )
}

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <CurrentUserContext.Provider value={person as never}>
        <Demo />
      </CurrentUserContext.Provider>
    </ToastProvider>
  </QueryClientProvider>,
)

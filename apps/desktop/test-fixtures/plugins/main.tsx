// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { createRoot } from 'react-dom/client'

import type { Destination, Plan, PluginOp, Snapshot } from '../../src/mexerica/plugins/contract'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', 'dark')
document.documentElement.classList.add('dark')
const { PluginPlanCard } = await import('../../src/mexerica/plugins/PlanCard')
const { PluginsPage } = await import('../../src/mexerica/plugins/PluginsPage')
const { queryClient } = await import('../../src/lib/query/client')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { queryKeys } = await import('../../src/lib/query/keys')
const { pluginKeys } = await import('../../src/mexerica/plugins/queries')
const { ChatDemo } = await import('./chat')
const { BotWhatsappSection } = await import('../../src/mexerica/whatsapp/WhatsappSection')
const { chatSnapshot } = await import('./chatData')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (new URLSearchParams(location.search).get('style') === 'classic')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')

const destinations: Destination[] = [
  {
    id: 'capy',
    name: 'Checkout',
    target: { provider: 'capy', project: 'checkout', captain: 'atlas' },
    detail: 'Visível à equipe Pomar',
    grants: { bento: 'approve' },
    actions: ['followUp', 'stop'],
    auto: { bento: { maxSteps: 3, maxPerDay: 10, spendLimit: 20 } },
  },
  {
    id: 'devin',
    name: 'Checkout',
    target: {
      provider: 'devin',
      project: 'pomar/checkout',
      organization: 'org-pomar',
      acuLimit: 5,
    },
    detail: 'Acesso verificado',
    grants: { bento: 'approve', lia: 'status' },
    actions: ['followUp', 'stop'],
  },
  {
    id: 'cursor',
    name: 'Site',
    target: { provider: 'cursor', project: 'https://github.com/pomar/site' },
    detail: 'Conta conectada',
    grants: { lia: 'approve' },
    actions: ['followUp', 'stop'],
  },
]
let plan: Plan = {
  id: 'plan',
  revision: 'r1',
  sessionId: 'private',
  botId: 'bento',
  project: 'Checkout',
  state: 'draft',
  createdAt: new Date().toISOString(),
  steps: [
    {
      destination: 'local',
      prompt:
        'Corrigir a duplicação de pedidos ao voltar à tela de pagamento. Trabalhar somente na implementação do checkout.',
      result: false,
      status: 'draft',
      label: 'Mexerica',
    },
    {
      destination: 'capy',
      prompt:
        'Criar testes de regressão para pedidos duplicados. Trabalhar apenas nos testes do checkout.',
      result: false,
      status: 'draft',
      label: 'Capy · Atlas',
    },
    {
      destination: 'devin',
      prompt: 'Revisar a lógica existente de pagamento e apontar riscos. Não alterar arquivos.',
      result: true,
      status: 'draft',
      label: 'Devin',
    },
  ],
}
const params = new URLSearchParams(location.search)
const single = params.has('single')

if (params.get('theme') === 'light') {
  localStorage.setItem('nuphos.theme', 'light')
  document.documentElement.classList.remove('dark')
  document.documentElement.classList.add('light')
}

if (single) plan = { ...plan, steps: plan.steps.slice(1, 2) }
const held = params.get('held')

if (held) plan = { ...plan, heldBy: held as NonNullable<Plan['heldBy']> }
const user = { id: 'demo', name: 'Guilherme', username: 'demo', email: 'demo@example.invalid' }
const bots = [
  { sessionId: 'bento', title: 'Bento', avatar: '09-frida', isOwner: true },
  { sessionId: 'lia', title: 'Lia', avatar: '16-athena', isOwner: true },
  {
    sessionId: 'revisor',
    title: 'Revisor de pagamentos e conciliação bancária do time financeiro',
    avatar: '07-ada',
    isOwner: true,
  },
]

queryClient.setQueryData(queryKeys.agentSessions('demo'), bots)
let snapshot: Snapshot = {
  destinations,
  plans: [plan],
  providers: ['capy', 'devin', 'cursor', 'paradev', 't3'],
  services: ['capy', 'devin', 'cursor', 'paradev', 't3', 'cloudroom'],
  features: params.has('noauto') ? [] : ['autoDispatch'],
  spendUnits: { capy: 'credits', devin: 'acu' },
}
const previewApi = {
  mexericaPlugins: (_team: string, op: PluginOp) => {
    if (op.kind === 'list' && op.sessionId) return Promise.resolve(chatView())
    if (op.kind === 'revise')
      plan = {
        ...plan,
        revision: crypto.randomUUID(),
        steps: op.steps.map((step, index) => ({
          ...step,
          label: plan.steps[index]?.label ?? 'Mexerica',
          status: 'draft',
        })),
      }
    if (op.kind === 'confirm')
      plan = {
        ...plan,
        revision: crypto.randomUUID(),
        state: 'active',
        steps: plan.steps.map((step) => ({ ...step, status: 'queued' })),
      }
    if (op.kind === 'cancel')
      plan = {
        ...plan,
        revision: crypto.randomUUID(),
        state: 'cancelled',
        steps: plan.steps.map((step) => ({ ...step, status: 'cancelled' })),
      }
    snapshot = { ...snapshot, plans: [plan] }

    return Promise.resolve(snapshot)
  },
  agentListConversations: () => Promise.resolve({ conversations: bots, nextCursor: null }),
  ...componentsApi(),
  mexericaPluginCatalog: catalogApi(),
  mexericaWhatsappCapabilities: async () => ({
    riskNoticeVersion: 1,
    pairing: ['qr', 'code'],
    wake: ['on-demand'],
    power: ['view'],
    sendModes: ['ask'],
    intervalMinutes: { min: 15, max: 1440 },
    disconnectLocal: true,
    mediaStored: false,
    contacts: false,
    transcription: null,
  }),
  mexericaWhatsapp: async () => ({
    state: 'off',
    maskedNumber: null,
    pairedAt: null,
    settings: {},
    riskAccepted: false,
    turnRefusal: null,
  }),
}

/** The platform catalog: `?catalog=list|suspended|empty|error|slow`; absent means a server without it. */
function catalogApi() {
  const mode = params.get('catalog')
  const base = { version: '1.0.0', origin: 'builtin' as const, kind: ['connector'] }
  const mail = {
    ...base,
    id: 'mexerica.gmail',
    name: 'Gmail',
    description: 'Gives a bot access to the Gmail accounts its owner allows.',
  }
  const agenda = {
    ...base,
    id: 'acme.agenda',
    name: 'Agenda da equipe',
    description: 'Mostra os compromissos da equipe no chat.',
    origin: 'official' as const,
  }

  return async (_team: string) => {
    if (!mode) return { available: false }
    if (mode === 'error') throw new Error('offline')
    if (mode === 'slow') await new Promise((done) => setTimeout(done, 60_000))
    const plugins =
      mode === 'empty'
        ? []
        : mode === 'suspended'
          ? [
              { ...mail, state: 'unavailable' },
              { ...agenda, state: 'error' },
            ]
          : [
              { ...mail, state: 'available' },
              { ...agenda, state: 'available' },
            ]

    return { available: true, plugins }
  }
}

/** WhatsApp as the Plugins page sees it: `?whatsapp=installed` or `=update`; absent by default. */
function componentsApi() {
  type Status = import('../../shared/mexerica/plugin-components').ComponentStatus
  const mode = params.get('whatsapp')
  let status: Status = { id: 'whatsapp-bridge', latest: '0.2.0' }

  if (mode === 'installed') status = { ...status, installed: '0.2.0', previous: '0.1.0' }
  if (mode === 'update') status = { ...status, installed: '0.1.0' }
  const listeners = new Set<(state: Status[]) => void>()
  const emit = () => listeners.forEach((cb) => cb([status]))

  return {
    mexericaComponents: () => Promise.resolve([status]),
    mexericaComponentsCheck: () => Promise.resolve([status]),
    mexericaComponentAction: async (_id: string, action: string) => {
      status = { ...status, busy: action as Status['busy'] }
      emit()
      await new Promise((done) => setTimeout(done, 700))
      if (action === 'install' || action === 'update')
        status = {
          id: status.id,
          latest: status.latest,
          installed: status.latest,
          ...(status.installed && status.installed !== status.latest
            ? { previous: status.installed }
            : {}),
        }
      if (action === 'rollback' && status.previous)
        status = {
          id: status.id,
          latest: status.latest,
          installed: status.previous,
          previous: status.installed,
        }
      if (action === 'uninstall') status = { id: status.id, latest: status.latest }
      emit()

      return [status]
    },
    onMexericaComponents: (cb: (state: Status[]) => void) => {
      listeners.add(cb)

      return () => listeners.delete(cb)
    },
  }
}

const chatView = () =>
  chatSnapshot(snapshot, params.has('draft') ? { ...plan, project: 'Mexerica Power' } : undefined)

Object.assign(window, { api: previewApi })
queryClient.setQueryData(pluginKeys.list('demo', 'demo', 'private'), chatView())
queryClient.setQueryData(pluginKeys.list('demo', 'demo'), snapshot)

export function Demo() {
  const [page, setPage] = React.useState(new URLSearchParams(location.search).get('page') ?? 'plan')
  const [current, setCurrent] = React.useState(plan)

  return (
    <div className="min-h-screen bg-appBg text-main">
      <header className="flex items-center justify-between border-b border-border p-4">
        <strong className="text-xl">mexerica</strong>
        <nav className="flex gap-4">
          <button onClick={() => setPage('plan')}>Plano no chat</button>
          <button onClick={() => setPage('plugins')}>Plugins</button>
        </nav>
        <span className="text-xs text-secondary">Demonstração · dados fictícios</span>
      </header>
      {page === 'bot' ? (
        <main className="mx-auto max-w-sm space-y-3 p-8">
          <h1 className="font-semibold">Bento · painel do Bot</h1>
          <BotWhatsappSection teamId="demo" bot="bento" owned />
          <p className="text-xs text-secondary">Fim do painel</p>
        </main>
      ) : page === 'plugins' ? (
        <PluginsPage teamId="demo" userId="demo" />
      ) : page === 'chat' ? (
        <ChatDemo />
      ) : (
        <main className="mx-auto max-w-4xl space-y-6 p-8">
          <h1 className="font-semibold">Bento · Desenvolvimento</h1>
          <p className="ml-auto max-w-xl rounded-2xl bg-orange-500/10 p-4">
            {single
              ? 'Manda ao Capy no projeto Checkout criar testes para pedidos duplicados.'
              : 'No Checkout, corrija aqui os pedidos duplicados. Peça ao Capy os testes e ao Devin a revisão do pagamento.'}
          </p>
          <PluginPlanCard
            key={current.revision}
            plan={current}
            destinations={destinations}
            busy={false}
            onOperation={async (op) => {
              await window.api.mexericaPlugins('demo', op)
              setCurrent(plan)
            }}
          />
        </main>
      )}
    </div>
  )
}
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider value={user}>
      <Demo />
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)

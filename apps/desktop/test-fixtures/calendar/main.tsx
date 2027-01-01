// The automation calendar with made-up data, for screenshots: vite --config vite.calendar-preview.config.mjs
// Open ?theme=light|dark&style=classic&lang=pt-BR; ?fail makes every write be refused,
// ?week fills the week with long, clashing and all-day personal items; ?saving shows a change on its way.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { freshnessApi } from './freshness'
import { googleDemo } from './google'
import { savingDemo } from './saving'

import type { AgentTrigger, AgentTriggerItem } from '../../src/api/agent-trigger-types'

const params = new URLSearchParams(location.search)
const quoteDemo = params.has('quotes')
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
document.documentElement.classList.add(theme)
const exampleQuotes: AgentTriggerItem[] = [478, 479, 480, 481, 482, 483, 484, 485].map((order) => ({
  id: String(order),
  key: `pedido:${String(order)}`,
  status: 'handled',
  jobPhase: 'completed',
  handledAt: new Date().toISOString(),
  job: { sessionId: `job-${String(order)}`, title: `Pedido ${String(order)}` },
  quote:
    order === 482 || order === 484
      ? { status: 'missing' }
      : order === 485
        ? { status: 'unconfirmed' }
        : { status: 'delivered', versionId: `v-${String(order)}` },
}))

function quoteExample(id: string, versionId: string) {
  if (
    !exampleQuotes.some(
      (row) =>
        row.id === id && row.quote?.status === 'delivered' && row.quote.versionId === versionId,
    )
  )
    throw new Error('Quote unavailable')

  return {
    title: `Orçamento do pedido ${id}`,
    revision: 1,
    content: [
      'Caderno de capa dura · 12 unidades',
      'Caixa de lápis · 3 unidades',
      'Entrega em 5 dias úteis',
      'Validade da proposta · 10 dias',
    ].join('\n'),
  }
}

const now = new Date()
const at = (days: number, hour: number) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour).toISOString()
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
const routine = (row: Partial<AgentTrigger> & { id: string; name: string }): AgentTrigger => ({
  userId: 'u1',
  teamId: 'demo',
  triggerType: 'cron',
  timeZone: zone,
  targetSessionId: 'bot-1',
  messageTemplate: 'Leia os pedidos novos e escreva um resumo curto.',
  enabled: true,
  canManage: true,
  canRunNow: true,
  timeoutSeconds: null,
  stopPoints: ['Enviar o e-mail aos clientes', 'Mudar um preço'],
  itemJobs: true,
  createdAt: at(-30, 9),
  updatedAt: at(-30, 9),
  ...row,
})
let triggers = [
  routine({
    id: 't1',
    name: quoteDemo ? 'Orçamentos dos pedidos' : 'Resumo dos pedidos',
    cronExpression: '0 9 * * 1-5',
    ...(quoteDemo ? { requireQuote: true, quoteEditable: true } : {}),
  }),
  routine({
    id: 't2',
    name: 'Conferir estoque',
    cronExpression: '0 14 * * 2,4',
    targetSessionId: 'bot-2',
    enabled: false,
  }),
  routine({
    id: 't3',
    name: 'Fechamento da semana',
    cronExpression: '0 17 * * 5',
    missedRunAt: at(-1, 17),
    runAnomalies: [{ id: 'a1', kind: 'scheduled', at: at(-1, 17), reason: 'cut-off-after-tools' }],
  }),
]
const conversation = (sessionId: string, title: string) => ({
  sessionId,
  title,
  teamId: 'demo',
  isOwner: true,
  messageCount: 3,
  createdAt: at(-60, 9),
  lastActiveAt: at(-1, 9),
})
let items: AgentTriggerItem[] = quoteDemo
  ? exampleQuotes
  : [
      ['Pedido 4821: Ana Souza', 'order:4821', 'handled'],
      ['Pedido 4819: endereço corrigido', 'order:4819', 'handled'],
      ['Pedido 4817: troca de tamanho', 'order:4817', 'failed'],
      ['Pedido 4802: Loja Central', 'order:4802', 'again'],
      ['', 'order:4825', 'waiting'],
    ].map(([title, key, status], index) => ({
      id: `i${String(index)}`,
      key,
      status: status as AgentTriggerItem['status'],
      ...(title ? { handledAt: at(-1, 9), job: { sessionId: `job-${String(index)}`, title } } : {}),
    }))
const itemsAnswer = () => ({
  total: params.has('empty') ? 0 : quoteDemo ? 8 : 16,
  ...(params.has('empty')
    ? {}
    : {
        lastRun: {
          at: at(-1, 9),
          new: quoteDemo ? 8 : 3,
          redone: quoteDemo ? 0 : 1,
          already: quoteDemo ? 0 : 12,
          failed: 0,
          left: quoteDemo ? 0 : 1,
        },
      }),
  items: params.has('empty') ? [] : items,
})
const write = <T,>(answer: () => T): T => {
  if (params.has('fail')) throw new Error('fetch failed')

  return answer()
}
const known: Record<string, (...args: never[]) => unknown> = {
  agentListTriggers: () => triggers,
  agentGetTrigger: (id: string) => triggers.find((row) => row.id === id),
  agentUpdateTrigger: (id: string, patch: Partial<AgentTrigger>) =>
    write(() => {
      triggers = triggers.map((row) => (row.id === id ? { ...row, ...patch } : row))

      return triggers.find((row) => row.id === id)
    }),
  agentCreateTrigger: (input: Partial<AgentTrigger> & { name: string }) =>
    write(() => {
      const made = routine({ ...input, id: `t${String(triggers.length + 1)}` })

      triggers = [...triggers, made]

      return made
    }),
  agentTriggerItems: () => write(itemsAnswer),
  agentTriggerQuote: (_id: string, itemId: string, versionId: string) =>
    write(() => {
      if (params.has('revoked')) throw new Error('Quote unavailable')

      return quoteExample(itemId, versionId)
    }),
  agentTriggerItemAgain: (_id: string, itemId: string, again: boolean) =>
    write(() => {
      items = items.map((item) =>
        item.id === itemId ? { ...item, status: again ? 'again' : 'handled' } : item,
      )

      return itemsAnswer()
    }),
  agentRunTrigger: (id: string) =>
    write(() => ({ ok: true, fired: triggers.find((row) => row.id === id)?.name })),
  agentListConversations: () => ({
    conversations: [conversation('bot-1', 'Assistente da loja'), conversation('bot-2', 'Estoque')],
  }),
}

if (params.has('freshness')) Object.assign(known, freshnessApi(params.get('freshness')))
if (params.has('google')) Object.assign(known, googleDemo())
if (params.has('saving'))
  Object.assign(known, savingDemo(params.get('saving'), params.has('allday')))
const api = new Proxy(known, {
  get: (target, key: string) =>
    key === 'clock'
      ? undefined
      : async (...args: never[]) => (await target[key]?.(...args)) ?? null,
})

// The proxy makes every call asynchronous; the server address has to be read at once.
const week = params.has('week') ? (await import('./week')).weekTasks : undefined

Object.assign(window, {
  api: week
    ? new Proxy(api, {
        get: (target, key: string) => week[key as keyof typeof week] ?? target[key],
      })
    : api,
})
await import('../../src/index.css')
if (params.get('style') === 'classic') {
  await import('../../src/mexerica/theme/classic.css')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
}
const { startClockPreference } = await import('../../src/mexerica/clock-format/preference')

startClockPreference(params.get('lang') ?? 'pt-BR')
const { queryClient } = await import('../../src/lib/query/client')
const { QuoteDemo } = await import('./quotes')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { AutomationCalendarView } =
  await import('../../src/mexerica/calendar/AutomationCalendarView')

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      {quoteDemo ? (
        <QuoteDemo />
      ) : (
        <AutomationCalendarView teamId="demo" userId="u1" onOpenConversation={() => {}} />
      )}
    </ToastProvider>
  </QueryClientProvider>,
)

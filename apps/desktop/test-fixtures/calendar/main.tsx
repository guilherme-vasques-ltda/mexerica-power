// The automation calendar with made-up data, for screenshots: vite --config vite.calendar-preview.config.mjs
// Open ?theme=light|dark&style=classic&lang=pt-BR; ?fail makes every write be refused.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type { AgentTrigger } from '../../src/api/agent-trigger-types'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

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
  routine({ id: 't1', name: 'Resumo dos pedidos', cronExpression: '0 9 * * 1-5' }),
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
let items = [
  ['Pedido 4821: Ana Souza', 'order:4821', 'handled'],
  ['Pedido 4819: endereço corrigido', 'order:4819', 'handled'],
  ['Pedido 4817: troca de tamanho', 'order:4817', 'failed'],
  ['Pedido 4802: Loja Central', 'order:4802', 'again'],
  ['', 'order:4825', 'waiting'],
].map(([title, key, status], index) => ({
  id: `i${String(index)}`,
  key,
  status,
  ...(title ? { handledAt: at(-1, 9), job: { sessionId: `job-${String(index)}`, title } } : {}),
}))
const itemsAnswer = () => ({
  total: params.has('empty') ? 0 : 16,
  ...(params.has('empty')
    ? {}
    : { lastRun: { at: at(-1, 9), new: 3, redone: 1, already: 12, failed: 0, left: 1 } }),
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
const api = new Proxy(known, {
  get: (target, key: string) =>
    key === 'clock'
      ? undefined
      : async (...args: never[]) => (await target[key]?.(...args)) ?? null,
})

Object.assign(window, { api })
await import('../../src/index.css')
if (params.get('style') === 'classic') {
  await import('../../src/mexerica/theme/classic.css')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
}
const { startClockPreference } = await import('../../src/mexerica/clock-format/preference')

startClockPreference(params.get('lang') ?? 'pt-BR')
const { queryClient } = await import('../../src/lib/query/client')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { AutomationCalendarView } =
  await import('../../src/mexerica/calendar/AutomationCalendarView')

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <AutomationCalendarView teamId="demo" userId="u1" onOpenConversation={() => {}} />
    </ToastProvider>
  </QueryClientProvider>,
)

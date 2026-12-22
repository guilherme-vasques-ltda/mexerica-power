// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of the history window on made-up work: ?theme=light|dark, ?state=empty|partial|error, ?lang=.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { queryClient } from '../../src/lib/query/client'
import { startClockPreference } from '../../src/mexerica/clock-format/preference'
import { HistoryWindow } from '../../src/mexerica/berga/history/HistoryWindow'

import type { BergaOperation } from '../../src/mexerica/berga/contract'

const params = new URLSearchParams(location.search)
const state = params.get('state')

const at = (daysAgo: number, hour: number, minute: number) => {
  const date = new Date()

  date.setDate(date.getDate() - daysAgo)
  date.setHours(hour, minute, 0, 0)

  return date.toISOString()
}
const entries = [
  {
    kind: 'delegation',
    outcome: 'done',
    title: 'Conferir se a Aurora devolveu o contrato',
    botId: 'inbox',
    botName: 'Inbox',
    approval: 'person',
    sessionId: 's1',
    at: at(0, 9, 42),
  },
  {
    kind: 'plugin',
    outcome: 'unconfirmed',
    title: 'Corrigir o total do carrinho',
    botId: 'dev',
    botName: 'Dev',
    approval: 'rule',
    service: 'Capy',
    project: 'Loja',
    sessionId: 's2',
    at: at(0, 9, 10),
  },
  {
    kind: 'reply',
    outcome: 'done',
    title: 'Revisar fotos dos produtos novos',
    approval: 'rule',
    detail: 'sent_auto',
    sessionId: 's3',
    at: at(0, 8, 31),
  },
  {
    kind: 'delegation',
    outcome: 'review',
    title: 'Separar dois horários para a reunião',
    botId: 'agenda',
    botName: 'Agenda',
    approval: 'chat',
    sessionId: 's4',
    at: at(1, 17, 5),
  },
  {
    kind: 'reply',
    outcome: 'refused',
    title: 'Planilha de fornecedores',
    approval: 'person',
    detail: 'refused_busy',
    sessionId: 's5',
    at: at(1, 16, 20),
  },
  {
    kind: 'plugin',
    outcome: 'declined',
    title: 'Publicar a nova página de entrega',
    botId: 'dev',
    botName: 'Dev',
    service: 'Devin',
    project: 'Loja',
    sessionId: 's6',
    at: at(1, 11, 48),
  },
  {
    kind: 'delegation',
    outcome: 'failed',
    title: 'Baixar as notas de novembro',
    botId: 'inbox',
    botName: 'Inbox',
    sessionId: 's7',
    at: at(3, 10, 15),
  },
].map((entry, index) => ({ id: String(index), ...entry }))

Object.assign(window, {
  api: {
    appSetNativeTheme: () => Promise.resolve(),
    clock: {
      get: () => Promise.resolve({ format: 'system', system: 'h23' }),
      set: () => Promise.resolve(),
      subscribe: () => () => undefined,
    },
    mexericaBerga: (_team: string, op: BergaOperation) => {
      if (op.kind !== 'history') return Promise.resolve({ ok: true, value: { berga: 1 } })
      if (state === 'error') return Promise.resolve({ ok: false, status: 503, message: 'down' })
      const { bot, kind } = op.filter
      const shown = entries.filter(
        (entry) =>
          (!kind || entry.kind === kind) &&
          (!bot || ('botId' in entry ? entry.botId : 'berga') === bot) &&
          !(state === 'partial' && entry.kind === 'plugin'),
      )

      return Promise.resolve({
        ok: true,
        value: {
          entries: state === 'empty' ? [] : shown,
          nextCursor: null,
          unavailable: state === 'partial' ? ['plugin'] : [],
          bots: [
            { botId: 'inbox', name: 'Inbox' },
            { botId: 'agenda', name: 'Agenda' },
            { botId: 'dev', name: 'Dev' },
          ],
          retentionDays: { reply: 90, plugin: 7 },
        },
      })
    },
  },
})
startClockPreference(params.get('lang') ?? 'pt-BR')

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <div className="min-h-screen bg-appBg text-main">
        <HistoryWindow
          open
          onClose={() => undefined}
          teamId="t1"
          userId="u1"
          onOpenSession={() => undefined}
        />
      </div>
    </ThemeProvider>
  </QueryClientProvider>,
)

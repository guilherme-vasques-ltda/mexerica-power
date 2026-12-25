// What Berga and the Bots do without asking, on made-up data: ?page=settings|history.
import { QueryClientProvider } from '@tanstack/react-query'

import { ToolPartView } from '../../src/components/agent/panel/ToolPartView'
import { ChatLinkMenuContext } from '../../src/components/agent/chatLinkMenuContext'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { queryClient } from '../../src/lib/query/client'
import { AlonePanel } from '../../src/mexerica/act-alone/AlonePanel'
import { HistoryWindow } from '../../src/mexerica/berga/history/HistoryWindow'
import { startClockPreference } from '../../src/mexerica/clock-format/preference'

import type { ReactNode } from 'react'
import type { ToolPart } from '../../src/components/agent/panel/parts'
import type { AloneSettings } from '../../src/mexerica/act-alone/types'
import type { BergaOperation } from '../../src/mexerica/berga/contract'

const params = new URLSearchParams(location.search)
const page = params.get('page')
const RENAME = '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c10'
const PERSON = '5a541a44-b285-44ab-9e36-3853c710db68'
const NOTE = 'ad2fdce1-7342-4fa8-9798-755f7129c0fd'
const FACE = '7270e93c-2489-482c-8866-ce3debc1facb'
const TASK = 'c1f1a7a4-5f0e-4a53-9c1d-0d2f6f1b7e55'
const undone = new Set<string>()
let settings: AloneSettings = {
  off: false,
  ask: ['bot_face'],
  kinds: ['note', 'person', 'bot_face', 'rename', 'task'],
}

const renamed = [{ field: 'title', from: 'Conversa de terça', to: 'Orçamento da padaria' }]
const contact = [{ field: 'contact', from: 'ana@trigobom.example', to: 'ana@padariatrigo.example' }]
const text = [
  { field: 'body', from: 'Entrega às terças até 7h.', to: 'Entrega às quartas até 8h.' },
]
const face = [{ field: 'face', from: 'Codaba', to: 'Decopon' }]
const task = [
  { field: 'priority', from: 'none', to: 'high' },
  { field: 'due', from: '2026-12-28 09:00', to: '2026-12-29 09:00' },
]
const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString()
const entries = () =>
  [
    { id: RENAME, title: 'Orçamento da padaria', subject: 'rename', changes: renamed, at: at(4) },
    { id: PERSON, title: 'Ana Souza', subject: 'person', changes: contact, at: at(6) },
    { id: NOTE, title: 'Reunião com a Ana', subject: 'note', changes: text, at: at(9) },
    { id: TASK, title: 'Pagar o aluguel', subject: 'task', changes: task, at: at(12) },
    {
      id: FACE,
      title: 'Vendas',
      subject: 'bot_face',
      changes: face,
      at: at(1500),
      botId: 'vendas',
      botName: 'Vendas',
    },
  ].map(({ id, ...entry }) => ({
    botId: 'berga',
    ...entry,
    id: `change:${id}`,
    kind: 'change',
    approval: 'rule',
    sessionId: 's1',
    outcome: undone.has(id) ? 'undone' : 'done',
    ...(undone.has(id) ? {} : { undoId: id }),
  }))

function answer(op: BergaOperation): unknown {
  if (op.kind === 'capabilities') return { berga: 1, history: 1, actAlone: 1 }
  if (op.kind === 'alone') return settings
  if (op.kind === 'action') return { state: undone.has(op.id) ? 'undone' : 'done' }
  if (op.kind === 'setAlone') {
    const { change } = op

    settings =
      'off' in change
        ? { ...settings, off: change.off }
        : {
            ...settings,
            ask: [
              ...settings.ask.filter((kind) => kind !== change.kind),
              ...(change.ask ? [change.kind] : []),
            ],
          }

    return settings
  }
  if (op.kind === 'undoAction') {
    undone.add(op.id)

    return { state: 'undone' }
  }

  return {
    entries: entries(),
    nextCursor: null,
    unavailable: [],
    bots: [{ botId: 'vendas', name: 'Vendas' }],
    retentionDays: { reply: 90, plugin: 7, change: 30 },
  }
}

// An in-memory stand-in for the person's server: nothing leaves this page.
Object.assign(window, {
  api: {
    appSetNativeTheme: () => Promise.resolve(),
    clock: {
      get: () => Promise.resolve({ format: 'system', system: 'h23' }),
      set: () => Promise.resolve(),
      subscribe: () => () => undefined,
    },
    mexericaBerga: (_team: string, op: BergaOperation) =>
      Promise.resolve(
        op.kind === 'undoAction' && op.id === NOTE
          ? { ok: false, status: 409, message: 'changed' }
          : { ok: true, value: answer(op) },
      ),
  },
})
startClockPreference(params.get('lang') ?? 'pt-BR')

const part = (toolName: string, output: unknown): ToolPart => ({
  type: 'tool',
  toolCallId: toolName,
  toolName: `mcp__nuphos-tools__${toolName}`,
  state: 'output-available',
  output,
})
const PARTS = [
  part('rename_conversation', {
    acted: {
      id: RENAME,
      teamId: 't1',
      kind: 'rename',
      title: 'Orçamento da padaria',
      changes: renamed,
    },
  }),
  part('personal_person_update', {
    updated: {
      area: 'people',
      title: 'Ana Souza',
      open: '/teams/t1/people',
      acted: { id: PERSON, teamId: 't1' },
      changes: contact,
    },
  }),
  part('personal_note_update', {
    updated: {
      area: 'notes',
      title: 'Reunião com a Ana',
      open: '/teams/t1/notes',
      acted: { id: NOTE, teamId: 't1' },
      changes: text,
    },
  }),
  part('personal_task_update', {
    edited: {
      area: 'tasks',
      title: 'Pagar o aluguel',
      open: '/teams/t1/personal-tasks',
      acted: { id: TASK, teamId: 't1' },
      changes: task,
    },
  }),
]

function Me({ children }: { children: ReactNode }) {
  return (
    <p className="ml-auto max-w-md rounded-2xl bg-surface-muted px-4 py-3 text-[13px]">
      {children}
    </p>
  )
}

function Chat() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 p-8 text-[13px]">
      <Me>
        O e-mail da Ana agora é ana@padariatrigo.example e a entrega passou para quarta até 8h. Muda
        também o nome desta conversa para Orçamento da padaria e passa a tarefa do aluguel para o
        dia 29, com prioridade alta.
      </Me>
      <div className="flex flex-col gap-2">
        <p>Pronto, troquei tudo. Se algo não ficou como você queria, dá para desfazer aqui.</p>
        {PARTS.map((each) => (
          <ToolPartView key={each.toolCallId} part={each} now={0} />
        ))}
      </div>
    </main>
  )
}

const links = {
  open: () => true,
  openInApp: () => {},
  openExternal: () => {},
  copyLink: () => {},
}
const user = { id: 'demo', name: 'Bia', email: 'pessoa@exemplo.invalid', username: 'demo' }

function Page() {
  if (page === 'settings')
    return (
      <main className="mx-auto max-w-2xl p-8">
        <AlonePanel teamId="t1" userId="demo" />
      </main>
    )
  if (page === 'history')
    return (
      <HistoryWindow
        open
        onClose={() => undefined}
        teamId="t1"
        userId="demo"
        onOpenSession={() => undefined}
      />
    )

  return <Chat />
}

export function Preview() {
  return (
    <QueryClientProvider client={queryClient}>
      <CurrentUserContext.Provider value={user}>
        <ThemeProvider>
          <ChatLinkMenuContext.Provider value={links}>
            <div className="min-h-screen bg-appBg text-main">
              <Page />
            </div>
          </ChatLinkMenuContext.Provider>
        </ThemeProvider>
      </CurrentUserContext.Provider>
    </QueryClientProvider>
  )
}

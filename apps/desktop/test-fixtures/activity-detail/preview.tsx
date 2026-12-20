// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of the four technical activity levels on a made-up task:
// ?level=everything|hide-successful|hide-technical|zen, ?view=chat|appearance and ?theme=light|dark.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { AssistantMessage } from '../../src/components/agent/panel/AssistantMessage'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { queryClient } from '../../src/lib/query/client'
import { ActivityDetailMenu } from '../../src/mexerica/activity-detail/ActivityDetailMenu'
import { ActivityDetailPreference } from '../../src/mexerica/settings/ActivityDetailPreference'

import type { Message } from '../../src/components/agent/panel/model'
import type { Part, ToolPart } from '../../src/components/agent/panel/parts'

const params = new URLSearchParams(location.search)

Object.assign(window, { api: { agentNotifyStopped: () => Promise.resolve() } })

let nextId = 0
const tool = (toolName: string, input: unknown, extra: Partial<ToolPart> = {}): Part => ({
  type: 'tool',
  toolCallId: `call-${String(++nextId)}`,
  toolName,
  input,
  state: 'output-available',
  output: 'ok',
  ...extra,
})

const message: Message = {
  id: 'a1',
  role: 'assistant',
  createdAt: Date.UTC(2026, 11, 20, 12, 4),
  parts: [
    { type: 'reasoning', text: 'Vou ver as fotos novas e o arquivo da vitrine.' },
    tool('Read', { file_path: 'loja/vitrine.json' }),
    tool('Bash', { command: 'ls fotos/novas' }),
    { type: 'text', text: 'Achei 12 fotos novas. Vou trocar as da vitrine.' },
    tool('Edit', { file_path: 'loja/vitrine.json' }),
    tool(
      'Bash',
      { command: 'npm run otimizar-fotos' },
      { state: 'output-error', errorText: 'Uma foto está corrompida: tenis-azul.jpg' },
    ),
    tool('Bash', { command: 'npm run otimizar-fotos -- --pular tenis-azul.jpg' }),
    {
      type: 'text',
      text: 'Pronto: troquei 11 fotos da vitrine. A foto **tenis-azul.jpg** está corrompida e ficou de fora; mande outra quando puder.',
    },
  ],
}

function Chat() {
  return (
    <div className="min-h-screen bg-appBg text-main">
      <header className="flex h-11 items-center justify-between border-b border-line-control/60 px-4">
        <span className="text-[13px] font-medium">Revisar fotos dos produtos novos</span>
        <ActivityDetailMenu />
      </header>
      <main className="mx-auto max-w-[680px] space-y-4 px-6 py-6">
        <div className="ml-auto w-fit max-w-[80%] rounded-2xl bg-surface-sunken px-3.5 py-2 text-[14px]">
          Troque as fotos da vitrine pelas novas da pasta fotos/novas.
        </div>
        <AssistantMessage message={message} streaming={false} now={Date.UTC(2026, 11, 20, 12, 6)} />
      </main>
    </div>
  )
}

function Appearance() {
  return (
    <div className="min-h-screen bg-appBg p-8 text-main">
      <main className="mx-auto max-w-[640px] rounded-xl bg-surface-sheet p-8">
        <ActivityDetailPreference />
      </main>
    </div>
  )
}

export function Preview() {
  return (
    <ThemeProvider isolated>
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext.Provider
          value={{ id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' }}
        >
          {params.get('view') === 'appearance' ? <Appearance /> : <Chat />}
        </CurrentUserContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

const root = document.getElementById('root')

if (root) createRoot(root).render(<Preview />)

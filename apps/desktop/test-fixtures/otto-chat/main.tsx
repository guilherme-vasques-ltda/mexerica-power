import React from 'react'
import { createRoot } from 'react-dom/client'

import type { ToolPart } from '../../src/components/agent/panel/parts'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', 'pt-BR')
if (params.get('theme') === 'light') {
  localStorage.setItem('nuphos.theme', 'light')
  document.documentElement.classList.add('light')
} else {
  localStorage.setItem('nuphos.theme', 'dark')
  document.documentElement.classList.add('dark')
}

const { ToolPartView } = await import('../../src/components/agent/panel/ToolPartView')
const { AuthorizationActionContext } = await import('../../src/components/agent/panel/parts')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const now = Date.now()
const started = now - 9000
const tool = (id: string, name: string, seconds: number): ToolPart => ({
  type: 'tool',
  toolCallId: id,
  toolName: `mcp__nuphos-tools__${name}`,
  state: 'output-available',
  startedAt: started,
  completedAt: started + seconds * 1000,
  input: {},
  output: {},
})
const draft =
  'Pão de fermentação natural leva 36 horas do começo ao forno. A pressa fica do lado de fora da padaria. 🥖'

const scheduleCard: ToolPart = {
  type: 'tool',
  toolCallId: 'card',
  toolName: 'mcp__nuphos-tools__otto_schedule',
  state: 'approval-requested',
  input: {
    account: 'Ana Exemplo',
    network: 'x',
    items: [draft],
    at: '2026-12-20T08:00',
  },
}

export function Me({ children }: { children: React.ReactNode }) {
  return <p className="ml-auto max-w-xl rounded-2xl bg-surface-muted px-4 py-3">{children}</p>
}

export function Bot({ children }: { children: React.ReactNode }) {
  return <div className="mr-auto flex max-w-xl flex-col gap-2 p-1">{children}</div>
}

export function Chat() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-8">
      <h1 className="font-semibold">Redatora · conversa direta</h1>
      <Me>
        Escreve um post curto pro X da padaria falando do nosso pão de fermentação natural. Deixa
        como rascunho que eu vejo depois.
      </Me>
      <Bot>
        <ToolPartView part={tool('t1', 'otto_accounts', 1)} now={now} />
        <ToolPartView part={tool('t2', 'otto_create_post', 6)} now={now} />
        <ToolPartView part={tool('t3', 'otto_suggest_times', 2)} now={now} />
        <p>Pronto! Deixei este rascunho no Otto, na conta do X @ana_exemplo:</p>
        <blockquote className="rounded-xl border border-line-control/60 bg-surface p-3">
          {draft}
        </blockquote>
        <p>Nada foi publicado. Quer que eu agende? O Otto sugere amanhã às 8h.</p>
      </Bot>
      <Me>Agenda pra amanhã às 8h.</Me>
      <Bot>
        <p>Confira o post completo e aprove no cartão para eu agendar.</p>
        <ToolPartView part={scheduleCard} now={now} />
      </Bot>
      <div className="rounded-2xl border border-line-control/60 p-4 text-secondary">
        Enviar mensagem para Redatora
      </div>
    </main>
  )
}

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <div className="min-h-screen bg-appBg text-main">
    <header className="flex items-center justify-between border-b border-line-control/60 p-4">
      <strong className="text-xl">mexerica</strong>
      <span className="text-xs text-secondary">Demonstração · dados fictícios</span>
    </header>
    <AuthorizationActionContext.Provider
      value={{ decide: () => {}, activeToolCallId: 'card', readOnly: false }}
    >
      <Chat />
    </AuthorizationActionContext.Provider>
  </div>,
)

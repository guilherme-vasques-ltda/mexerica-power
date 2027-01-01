// The Issues screen with fictional data: no account, no service, nothing is sent.
// ?screen= list, board, unlinked, noaccount, reconnect, unavailable, off, consent, askcreate, readonly,
// fail, choose, empty, loading, error, offline, noserver, refuse, link, settings, create, keys
// The page of one issue: the names are at the top of issues-page-server.ts.
// &theme=light|dark &lang=pt-BR
import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { IssuesOperation } from '../../shared/mexerica/project-issues/request'

import { PAGES } from './issues-page-server'
import { answer } from './issues-server'
import { BOTS, PROJECT_ID, RUNNING, TEAM } from './issues-data'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const screen = params.get('screen') ?? 'list'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
document.documentElement.classList.add(theme)
if (screen === 'offline') Object.defineProperty(navigator, 'onLine', { get: () => false })

const api = {
  mexericaProjects: (_team: string, op: IssuesOperation | { kind: 'capabilities' }) =>
    answer(screen, op),
  agentListConversations: async () => ({
    conversations: BOTS.map((bot) => ({ ...bot, kind: 'bot' })),
  }),
}

;(window as unknown as { api: unknown }).api = new Proxy(api as Record<string, unknown>, {
  get: (target, name) => target[String(name)] ?? (async () => null),
})

const { ProjectIssues } = await import('../../src/mexerica/project-issues/ProjectIssues')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { toast } = await import('../../src/components/ui/toast')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { queryClient } = await import('../../src/lib/query/client')
const { publishRuntimeStates } = await import('../../src/lib/agentRuntimeStates')

await import('@fontsource-variable/nunito')
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

publishRuntimeStates(RUNNING.map((sessionId) => [sessionId, { state: 'active' }]))

export function Demo() {
  const [issueId, setIssueId] = useState<string | null>(PAGES[screen] ?? null)

  return (
    <main
      style={{ height: 'calc(100vh - 1rem)' }}
      className="m-2 flex flex-col overflow-hidden rounded-2xl border border-main bg-main text-main"
    >
      <ProjectIssues
        teamId={TEAM}
        projectId={PROJECT_ID}
        projectName="Loja Aurora"
        issueId={issueId}
        onIssueChange={setIssueId}
        onBack={() => toast.success('Voltaria ao projeto.')}
        onConnectLinear={() => toast.success('Abriria a página do Linear.')}
        onOpenTask={() => toast.success('Abriria a conversa do Trabalho.')}
      />
    </main>
  )
}

createRoot(document.getElementById('root') ?? document.body).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider
      value={{ id: 'demo', name: 'Marina', username: 'demo', email: 'demo@example.invalid' }}
    >
      <ToastProvider>
        <Demo />
      </ToastProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)

/** Screens that are a dialog: press what opens it, once it is there. */
const OPENS: Record<string, string> = {
  link: 'Ligar ao Linear',
  settings: 'Linear neste projeto',
  create: 'Criar issue',
  keys: 'Atalhos',
}
const wanted = OPENS[screen]

if (wanted) {
  const timer = setInterval(() => {
    const button = [...document.querySelectorAll('button')].find((each) =>
      (each.getAttribute('aria-label') ?? each.textContent ?? '').startsWith(wanted),
    )

    if (!button) return
    clearInterval(timer)
    button.click()
  }, 100)
}

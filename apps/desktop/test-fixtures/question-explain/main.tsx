// "I don't understand" on the real question cards, with fictitious data:
// ?theme=light|dark, ?style=classic, ?locale=pt-BR|ur, ?surface=chat|inbox and
// ?state=available|pending|explained|used|old. A tap goes to pending, then explained.
import '@fontsource-variable/nunito'

import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { AgentConversation, AgentInputRequest } from '../../src/api/agent-types'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.clear()
localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
if (params.get('style') === 'classic') localStorage.setItem('mexerica.style', 'classic')
document.documentElement.classList.toggle('light', theme === 'light')

const text = `Você tem uma lista nova de preços. Quero saber se já posso trocar a antiga por ela no site.

- **Publicar agora:** quem entrar no site já vê os preços novos.
- **Esperar:** nada muda por enquanto.

É como trocar as etiquetas da prateleira: depois da troca, o cliente paga o preço da etiqueta nova.`
const STATES: Record<string, AgentInputRequest['explain']> = {
  available: { status: 'available' },
  pending: { status: 'pending' },
  explained: { status: 'available', text },
  used: { status: 'used', text },
}
const askedAt = new Date(Date.now() - 120_000).toISOString()

Object.assign(window, {
  api: new Proxy({} as Record<string, unknown>, {
    get: (_target, key) =>
      typeof key !== 'string' || key === 'then'
        ? undefined
        : key === 'agentExplainDecision'
          ? () => {
              window.dispatchEvent(new Event('preview:asked'))

              return Promise.resolve({ ok: true })
            }
          : () => Promise.resolve(null),
  }),
})

const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../src/lib/query/client')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { BotChatQuestion } = await import('../../src/components/channels/BotChatQuestions')
const { DecisionCard } = await import('../../src/views/inbox/DecisionCard')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
await import('../../src/mexerica/theme/rtl.css')

const conversation = {
  sessionId: 'bot-1',
  title: 'Bot da Loja',
  canManage: true,
} as AgentConversation
const nothing = () => undefined

export function Preview() {
  const [state, setState] = useState(params.get('state') ?? 'available')

  useEffect(() => {
    const ask = () => {
      setTimeout(() => setState('pending'), 300)
      setTimeout(() => setState('explained'), 2_500)
    }

    window.addEventListener('preview:asked', ask)

    return () => window.removeEventListener('preview:asked', ask)
  }, [])
  const request: AgentInputRequest = {
    id: 'q1',
    category: 'approval',
    question: 'Posso publicar a nova tabela de preços?',
    body: 'A tabela v2 sobrescreve o catálogo em produção e invalida o cache.',
    options: ['Publicar agora', 'Esperar'],
    askedAt,
    status: 'open',
    explain: STATES[state],
  }

  return (
    <div data-shot className="min-h-screen bg-canvas p-8 text-main">
      <div className="mx-auto max-w-[680px]">
        {params.get('surface') === 'inbox' ? (
          <DecisionCard
            teamId="team"
            conversation={conversation}
            bot={undefined}
            request={request}
            keys
            onAnswer={nothing}
            onSnooze={nothing}
            onDismiss={nothing}
            onOpenSource={nothing}
          />
        ) : (
          <BotChatQuestion
            request={{ sessionId: 'bot-1', title: 'Bot da Loja', inputRequest: request }}
            teamId="team"
            dismissible
            onOpenSession={nothing}
            onAnswer={nothing}
          />
        )}
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <Preview />
    </ThemeProvider>
  </QueryClientProvider>,
)

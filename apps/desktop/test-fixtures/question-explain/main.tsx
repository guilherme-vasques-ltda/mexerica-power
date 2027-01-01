// "I don't understand" on the real question and approval cards, with fictitious data:
// ?theme=light|dark, ?style=classic, ?locale=pt-BR|ur and
// ?surface=chat|inbox|approval-panel|approval-chat|approval-inbox. On the question cards,
// ?questions=3 asks three at once, which the card shows one at a time, and
// ?state=available|pending|explained|used|old, and a tap goes to pending, then explained. On the
// approval cards, ?wait= is how long the explanation takes and ?ai=none is no AI to write it.
// `window.decided` keeps every choice made: scripts/test-explain-place.mjs reads it.
import '@fontsource-variable/nunito'

import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { ApprovalExplanation } from '../../src/api/agent-chat-types'
import type { AgentConversation, AgentInputRequest } from '../../src/api/agent-types'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.clear()
localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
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

const decided: unknown[] = []
const decide = (...args: unknown[]) => {
  decided.push(args)
}
const wait = Number(params.get('wait') ?? 2_000)
const explainApproval = () =>
  new Promise<ApprovalExplanation>((resolve, reject) => {
    setTimeout(() => {
      if (params.get('ai') === 'none')
        reject(new Error('x __ATLAS_API_ERROR__{"message":"x","code":"approval_explain_no_model"}'))
      else resolve({ text: 'O Bot vai apagar a pasta.\n\nSe não, ela fica como está.', more: true })
    }, wait)
  })
const calls: Record<string, (...args: unknown[]) => unknown> = {
  agentExplainDecision: () => {
    window.dispatchEvent(new Event('preview:asked'))

    return Promise.resolve({ ok: true })
  },
  agentExplainToolApproval: explainApproval,
  agentDecideToolApproval: (...args) => {
    decide(...args)

    return Promise.resolve({ ok: true })
  },
}

Object.assign(window, {
  decided,
  api: new Proxy({} as Record<string, unknown>, {
    get: (_target, key) =>
      typeof key !== 'string' || key === 'then'
        ? undefined
        : (calls[key] ?? (() => Promise.resolve(null))),
  }),
})

const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../src/lib/query/client')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { BotChatQuestion } = await import('../../src/components/channels/BotChatQuestions')
const { DecisionCard } = await import('../../src/views/inbox/DecisionCard')
const { AuthorizationApprovalActions } =
  await import('../../src/components/agent/panel/AuthorizationActions')
const { AuthorizationActionContext } = await import('../../src/components/agent/panel/parts')
const { BotChatToolApproval } = await import('../../src/components/channels/BotChatToolApproval')
const { ToolApprovalCard } = await import('../../src/views/inbox/ToolApprovalCard')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
await import('../../src/mexerica/theme/rtl.css')

const conversation = {
  sessionId: 'bot-1',
  title: 'Bot da Loja',
  canManage: true,
} as AgentConversation
const nothing = () => undefined
const input = { command: 'rm -rf ~/Fotos' }

function Approval({ surface }: { surface: string }) {
  if (surface === 'approval-panel')
    return (
      <AuthorizationActionContext.Provider
        value={{ activeToolCallId: 'call-1', readOnly: false, decide, explain: explainApproval }}
      >
        <AuthorizationApprovalActions toolCallId="call-1" explainId="wait-1" />
      </AuthorizationActionContext.Provider>
    )
  if (surface === 'approval-chat')
    return (
      <BotChatToolApproval
        teamId="team"
        botId="bot-1"
        approval={{
          waitId: 'wait-1',
          toolCallId: 'call-1',
          title: input.command,
          description: '',
          input,
          at: Date.parse(askedAt),
          persistent: true,
          explainable: true,
        }}
      />
    )

  return (
    <ToolApprovalCard
      teamId="team"
      row={{
        conversation,
        bot: undefined,
        request: {
          id: 'tool-approval:wait-1',
          category: 'tool-approval',
          question: input.command,
          toolCallId: 'call-1',
          approvalWaitId: 'wait-1',
          approvalExplainable: true,
          input,
          askedAt,
          status: 'open',
        },
      }}
      onOpenSource={nothing}
    />
  )
}

export function Preview() {
  const [state, setState] = useState(params.get('state') ?? 'available')
  const surface = params.get('surface') ?? 'chat'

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
    ...(params.get('questions') === '3' && {
      question: 'Preparar a campanha',
      body: undefined,
      options: [],
      explain: undefined,
      questions: [
        { question: 'Quem é o público?', options: ['Clientes atuais', 'Pessoas novas'] },
        { question: 'Qual é o formato?', options: ['Quadrado', 'Vertical'] },
        { question: 'Qual capa usar?', options: ['Pôr do sol', 'Mar aberto'] },
      ].map((item) => ({ ...item, multiSelect: false })),
    }),
  }

  return (
    <div data-shot className="min-h-screen bg-canvas p-8 text-main">
      <div className="mx-auto max-w-[680px]">
        {surface.startsWith('approval') ? (
          <Approval surface={surface} />
        ) : surface === 'inbox' ? (
          <DecisionCard
            teamId="team"
            conversation={conversation}
            bot={undefined}
            request={request}
            keys
            onAnswer={decide}
            onSnooze={decide}
            onDismiss={decide}
            onOpenSource={nothing}
          />
        ) : (
          <BotChatQuestion
            request={{ sessionId: 'bot-1', title: 'Bot da Loja', inputRequest: request }}
            teamId="team"
            dismissible
            onOpenSession={nothing}
            onAnswer={decide}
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

// Saved answers on their real screens, with fictitious data: ?view=chat|used|list,
// ?theme=light|dark, ?style=classic, ?locale=pt-BR|ur and
// ?state=ok|viewer|replace|fail|empty|paused|failed|loading|gone.
import '@fontsource-variable/nunito'

import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const view = params.get('view') ?? 'chat'
const state = params.get('state') ?? 'ok'
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'

localStorage.clear()
localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
if (params.get('style') === 'classic') localStorage.setItem('mexerica.style', 'classic')
document.documentElement.classList.toggle('light', theme === 'light')

const question = 'Quando o cliente não diz o tamanho, o que eu faço?'
const details = 'Vale para camisetas e moletons. Calçados têm outra tabela.'
const options = ['Pergunto o tamanho', 'Mostro a tabela de medidas', 'Sugiro o mais vendido']
const answer = (id: string, over: object = {}) => ({
  id,
  question,
  body: details,
  options,
  multiSelect: false,
  answer: { choices: [options[1]] },
  scope: 'agent',
  agentSessionId: 'nina',
  agentName: 'Nina',
  keptBy: { userId: 'voce', name: 'Você' },
  version: 1,
  createdAt: '2026-12-28T15:00:00.000Z',
  updatedAt: '2026-12-28T15:00:00.000Z',
  canManage: true,
  ...over,
})
const written = (id: string, q: string, text: string, over: object = {}) =>
  answer(id, { question: q, body: undefined, options: [], answer: { text }, ...over })
let items = [
  answer('1'),
  written('2', 'Como começo as respostas para clientes?', 'Oi, com o primeiro nome', {
    scope: 'team',
    keptBy: { userId: 'marina', name: 'Marina' },
    editedBy: { userId: 'voce', name: 'Você' },
    canManage: state !== 'viewer',
  }),
  written('3', 'Que nome uso para a coleção nova?', 'Coleção Quintal, com inicial maiúscula', {
    scope: 'project',
    projectId: '11111111-1111-4111-8111-111111111111',
  }),
  written('4', 'O resumo da semana vai em lista ou em texto?', 'Lista curta'),
]
const places: Record<string, Record<string, unknown>> = {
  agent: { exists: true, canWrite: true, name: 'Nina', agentSessionId: 'nina' },
  project: { exists: true, canWrite: true, name: 'Loja Ipê', projectId: 'p' },
  team: { exists: true, canWrite: state !== 'viewer' },
}

if (state === 'replace')
  places.agent!.saved = { id: '9', version: 1, answer: { choices: [options[0]] } }

const fail = () => Promise.reject(new Error('offline'))
const known: Record<string, (...args: never[]) => unknown> = {
  mexericaSavedAnswersOffered: () => Promise.resolve(true),
  mexericaSavedAnswers: () => {
    if (state === 'failed') return fail()
    if (state === 'loading') return new Promise(() => {})

    return Promise.resolve({
      items: state === 'empty' ? [] : state === 'gone' ? items.slice(1) : items,
      paused: state === 'paused',
    })
  },
  mexericaKeepableQuestion: () =>
    Promise.resolve({
      canKeep: true,
      said: { question, body: details, answer: { choices: [options[1]] } },
      places: Object.fromEntries(
        Object.entries(places).map(([scope, { exists: _exists, ...place }]) => [scope, place]),
      ),
    }),
  mexericaKeepAnswer: (_team: never, _request: never, where: never) => {
    if (state === 'fail') return fail()
    const { scope } = where as { scope: string }

    places[scope]!.saved = { id: '1', version: 1, answer: { choices: [options[1]] } }

    return Promise.resolve(answer('1', { scope }))
  },
  mexericaDeleteSavedAnswer: (_team: never, id: never) => {
    items = items.filter((item) => item.id !== id)

    return Promise.resolve()
  },
  mexericaProjects: (_team: never, op: never) => {
    const project = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Loja Ipê',
      folder: 'Mexerica/loja-ipe',
      repos: [],
      instructions: '',
      visibility: 'team',
      memberIds: [],
      createdBy: 'voce',
      canEdit: true,
      revision: 1,
    }
    const { kind } = op as { kind: string }

    return Promise.resolve({
      ok: true,
      value: kind === 'capabilities' ? { projects: 1 } : { projects: [project] },
    })
  },
  appSetNativeTheme: () => Promise.resolve(),
}

Object.assign(window, {
  api: new Proxy(known, {
    get: (target, key) =>
      typeof key !== 'string' || key === 'then'
        ? undefined
        : (target[key] ?? (() => Promise.resolve(null))),
  }),
})

const { applyStyle, readStyle } = await import('../../src/mexerica/theme/style')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../src/lib/query/client')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { CardConversationContext, ConnectCardContext } =
  await import('../../src/components/agent/panel/connectCardContext')
const { DecisionAnswersContext } = await import('../../src/components/agent/panel/decisionAnswers')
const { ChoiceCard } = await import('../../src/components/agent/panel/ChoiceCard')
const { ToolPartView } = await import('../../src/components/agent/panel/ToolPartView')
const { MemorySettings } = await import('../../src/mexerica/memory-center/MemorySettings')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
applyStyle(readStyle())

const team = { id: 'equipe', name: 'Loja Ipê' } as never

export function Chat() {
  const { canManage: _manage, ...used } = answer('1')

  return (
    <div className="mx-auto flex max-w-[640px] flex-col gap-4 rounded-xl bg-surface-sheet p-6 text-[14px] text-main">
      <div className="user-message-bubble ml-auto max-w-[82%] rounded-2xl px-3.5 py-2">
        {view === 'used'
          ? 'Nina, responda ao João. Ele quer o moletom verde.'
          : 'Nina, escreva a resposta para a Marta. Ela quer a camiseta azul, mas não disse o tamanho.'}
      </div>
      {view === 'used' ? (
        <ToolPartView
          now={0}
          part={{
            type: 'tool',
            toolCallId: 'used',
            toolName: 'use_saved_answer',
            input: { id: '1' },
            state: 'output-available',
            output: [
              {
                type: 'text',
                text: JSON.stringify({ status: 'used_saved_answer', savedAnswer: used }),
              },
            ],
          }}
        />
      ) : (
        <ChoiceCard
          toolCallId="call"
          requestId="req"
          category="preference"
          question={question}
          body={details}
          options={options}
          state="closed"
        />
      )}
      <p>
        {view === 'used'
          ? 'O rascunho para o João está pronto. Falta o seu OK para enviar.'
          : 'Pronto. O rascunho para a Marta ficou pronto.'}
      </p>
    </div>
  )
}

export function Preview() {
  if (view === 'list')
    return (
      <div className="flex h-screen flex-col bg-surface-sheet">
        <MemorySettings team={team} tab="saved-answers" onSelect={() => undefined} />
      </div>
    )

  return (
    <main className="min-h-screen bg-appBg p-4">
      <Chat />
    </main>
  )
}

const root = document.getElementById('root')

if (root)
  createRoot(root).render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext value={{ id: 'voce' } as never}>
          <CardConversationContext value={{ teamId: 'equipe', sessionId: 'nina' }}>
            <ConnectCardContext value={{ send: () => true }}>
              <DecisionAnswersContext value={new Map([['call', { option: options[1]! }]])}>
                <ToastProvider>
                  <div className="text-primary">
                    <Preview />
                  </div>
                </ToastProvider>
              </DecisionAnswersContext>
            </ConnectCardContext>
          </CardConversationContext>
        </CurrentUserContext>
      </QueryClientProvider>
    </ThemeProvider>,
  )

// "Summarize conversation" on the real button, with fictitious data: ?theme=light|dark,
// ?style=classic, ?locale=pt-BR|ur and ?state=ready|pending|empty|unsupported|gone.
import '@fontsource-variable/nunito'

import { createRoot } from 'react-dom/client'

import type { ChatSummary } from '../../shared/mexerica/chat-summary'
import type { UserInfo } from '../../src/types'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const state = params.get('state') ?? 'ready'

localStorage.clear()
localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
if (params.get('style') === 'classic') document.documentElement.dataset.mexericaStyle = 'classic'
document.documentElement.classList.toggle('light', theme === 'light')

const source = (index: number) => ({ messageId: `m${String(index)}`, index, revision: 'r' })
const summary: ChatSummary = {
  version: 1,
  sessionId: 'sample',
  partial: true,
  items: [
    {
      kind: 'asked',
      text: 'Trocar as etiquetas de preço da vitrine da loja de exemplo.',
      sources: [source(1)],
    },
    {
      kind: 'happened',
      text: 'O Bot disse que montou duas versões das etiquetas.',
      sources: [source(2), source(4)],
    },
    { kind: 'happened', text: 'A versão azul foi a escolhida.', sources: [source(5)] },
    { kind: 'pending', text: 'Falta escolher o dia da troca.', sources: [source(6)] },
  ],
}

window.api = {
  mexericaChatSummaryAvailable: () => Promise.resolve(true),
  mexericaChatSummary: () => {
    if (state === 'pending') return new Promise(() => {})
    if (state === 'empty' || state === 'unsupported')
      return Promise.reject(
        new Error(`x __ATLAS_API_ERROR__{"message":"x","code":"chat_summary_${state}"}`),
      )

    return Promise.resolve(summary)
  },
  mexericaChatSummarySources: (
    _team: string,
    sessionId: string,
    sources: { messageId: string }[],
  ) =>
    Promise.resolve({
      version: 1,
      sessionId,
      messageIds: state === 'gone' ? [] : sources.map(({ messageId }) => messageId),
    }),
  agentFollowChanges: () => Promise.resolve(),
  onAgentChanges: () => () => {},
} as unknown as typeof window.api

const [{ QueryClientProvider }, { queryClient }, { ToastProvider }, { CurrentUserContext }, view] =
  await Promise.all([
    import('@tanstack/react-query'),
    import('../../src/lib/query/client'),
    import('../../src/components/ui/ToastProvider'),
    import('../../src/hooks/useCurrentUser'),
    import('../../src/mexerica/chat-summary/ChatSummaryButton'),
    import('../../src/index.css').then(() => import('../../src/mexerica/theme/classic.css')),
  ])

createRoot(document.querySelector('#root')!).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <CurrentUserContext.Provider value={{ id: 'sample' } as UserInfo}>
        <div className="flex h-screen flex-col bg-surface-sheet text-main">
          <div className="flex items-center justify-between border-b border-line-control/60 px-3 py-2 text-[13px] font-medium">
            <span>Vitrine de exemplo</span>
            <view.ChatSummaryButton teamId="team" sessionId="sample" kind="agent" visible />
          </div>
        </div>
      </CurrentUserContext.Provider>
    </ToastProvider>
  </QueryClientProvider>,
)

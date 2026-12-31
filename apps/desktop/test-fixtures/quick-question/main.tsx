// The quick question dialog with invented answers: ?theme=light|dark, ?locale=pt-BR|ur and
// ?state=empty|answering|sources|partial|no-service|limit|unsupported|error.
import '@fontsource-variable/nunito'

import { createRoot } from 'react-dom/client'

import type { QuickQuestionOffer, QuickQuestionRequest } from '../../shared/mexerica/quick-question'
import type { UserInfo } from '../../src/types'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const state = params.get('state') ?? 'empty'

localStorage.clear()
localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.toggle('light', theme === 'light')

const offer: QuickQuestionOffer = {
  version: 1,
  ai: state === 'unsupported' ? 'unsupported' : 'ready',
  connections: [{ runtimeId: 'sample', label: 'Minha IA', models: [] }],
  research:
    state === 'no-service'
      ? { service: null, ready: false, callsPerQuestion: 3, callsPerDay: 50 }
      : { service: 'Exa', ready: true, callsPerQuestion: 3, callsPerDay: 50 },
}
const refusals: Record<string, string> = {
  limit: 'research_daily_limit',
  error: 'quick_question_unavailable',
}
const page = (id: number, title: string, reading: string) => ({
  id,
  title,
  url: `https://example.com/${String(id)}`,
  domain: 'example.com',
  date: '2026-03-12',
  reading,
})

window.api = {
  mexericaQuickQuestionOffer: () => Promise.resolve(offer),
  mexericaAskQuickQuestion: ({ id }: QuickQuestionRequest) => {
    if (state === 'answering') return new Promise(() => {})
    if (refusals[state])
      return Promise.reject(
        new Error(`x __ATLAS_API_ERROR__{"message":"x","code":"${refusals[state]}"}`),
      )

    return Promise.resolve({
      version: 1,
      id,
      service: 'Exa',
      research: state === 'partial' ? 'partial' : 'done',
      text: 'A feira de exemplo acontece aos sábados, das 8h às 13h [1].\n\nEm dias de chuva ela vai para o galpão ao lado da praça [2]. A inscrição de novos feirantes abre em março [3].',
      sources: [
        page(1, 'Calendário da feira de exemplo', 'consulted'),
        page(2, 'Aviso sobre dias de chuva', state === 'partial' ? 'found' : 'partial'),
        page(3, 'Inscrições para feirantes', 'found'),
      ],
    })
  },
  mexericaCancelQuickQuestion: () => Promise.resolve(),
} as unknown as typeof window.api

const [{ ToastProvider }, { CurrentUserContext }, { QuickQuestionDialog }, store] =
  await Promise.all([
    import('../../src/components/ui/ToastProvider'),
    import('../../src/hooks/useCurrentUser'),
    import('../../src/mexerica/quick-question/QuickQuestionDialog'),
    import('../../src/mexerica/quick-question/store'),
    import('../../src/index.css').then(() => import('../../src/mexerica/theme/classic.css')),
  ])

createRoot(document.querySelector('#root')!).render(
  <ToastProvider>
    <CurrentUserContext.Provider value={{ id: 'sample' } as UserInfo}>
      <div className="h-screen bg-surface-sheet text-main">
        <QuickQuestionDialog teamId="team" userId="sample" onClose={() => {}} />
      </div>
    </CurrentUserContext.Provider>
  </ToastProvider>,
)

if (!['empty', 'no-service', 'unsupported'].includes(state)) {
  const scope = store.quickQuestionScope('team', 'sample')

  store.updateQuickQuestion(scope, { draft: 'Quando é a feira de exemplo?', search: true })
  // Once the toast provider listens.
  setTimeout(() => {
    void store.askQuickQuestion(scope, {
      teamId: 'team',
      runtimeId: 'sample',
      locale: 'pt-BR',
      search: true,
    })
  }, 100)
}

// The quick question dialog with invented answers: ?theme=light|dark, ?locale=pt-BR|ur and
// ?state=empty|answering|sources|partial|further|no-service|limit|unsupported|error.
// `further` opens the preview: a public source, a partial page, and a private link.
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
const page = (
  id: number,
  title: string,
  reading: string,
  extra: { url?: string; domain?: string; next?: string } = {},
) => ({
  id,
  title,
  url: extra.url ?? `https://example.com/${String(id)}`,
  domain: extra.domain ?? 'example.com',
  date: '2026-03-12',
  reading,
  ...(extra.next ? { next: extra.next } : {}),
})

window.api = {
  mexericaQuickQuestionOffer: () => Promise.resolve(offer),
  mexericaAskQuickQuestion: ({ id }: QuickQuestionRequest) => {
    if (state === 'answering') return new Promise(() => {})
    if (refusals[state])
      return Promise.reject(
        new Error(`x __ATLAS_API_ERROR__{"message":"x","code":"${refusals[state]}"}`),
      )

    const further = state === 'further'

    return Promise.resolve({
      version: 1,
      id,
      service: 'Exa',
      research: state === 'partial' || further ? 'partial' : 'done',
      text: further
        ? 'A feira de exemplo acontece aos sábados, das 8h às 13h [1].\n\nO aviso interno fica no galpão [3].'
        : 'A feira de exemplo acontece aos sábados, das 8h às 13h [1].\n\nEm dias de chuva ela vai para o galpão ao lado da praça [2]. A inscrição de novos feirantes abre em março [3].',
      sources: further
        ? [
            page(1, 'Calendário da feira de exemplo', 'consulted'),
            page(2, 'Aviso sobre dias de chuva', 'partial', {
              next: '11111111-1111-4111-8111-111111111111:1',
            }),
            page(3, 'Quadro interno do galpão', 'found', {
              url: 'http://galpao.local/notes',
              domain: 'galpao.local',
            }),
          ]
        : [
            page(1, 'Calendário da feira de exemplo', 'consulted'),
            page(2, 'Aviso sobre dias de chuva', state === 'partial' ? 'found' : 'partial'),
            page(3, 'Inscrições para feirantes', 'found'),
          ],
    })
  },
  mexericaCancelQuickQuestion: () => Promise.resolve(),
  mexericaContinueQuickQuestion: () =>
    Promise.resolve({ version: 1, text: 'O galpão abre às 7h.', reading: 'consulted' }),
  agentListConversations: () =>
    Promise.resolve({
      conversations: [
        {
          sessionId: 'agent-1',
          title: 'Feira',
          isOwner: true,
          avatar: 'capybara',
          kind: 'bot',
        },
      ],
    }),
  mexericaDrive: (_teamId: string, op: { kind: string }) => {
    if (op.kind === 'hosts')
      return Promise.resolve({
        ok: true,
        value: { hosts: [{ id: 'desk', label: 'Este computador', state: 'ready' }] },
      })

    return Promise.resolve({ ok: true, value: { driveCopyKey: true } })
  },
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

if (state === 'further') {
  const open = () => {
    const button = document.querySelector('[data-take-further]')

    if (button instanceof HTMLButtonElement) button.click()
    else requestAnimationFrame(open)
  }

  setTimeout(open, 200)
}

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

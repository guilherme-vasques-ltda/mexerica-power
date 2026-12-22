// "Keep this way of working?" on the real composer, with fictitious data:
// ?theme=light|dark, ?locale=pt-BR|ur and ?state=asking|changed|failed|remembered|methods|remove.
import '@fontsource-variable/nunito'

import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const state = params.get('state') ?? 'asking'
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.clear()
localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.toggle('light', theme === 'light')

const proposal = {
  id: 'a'.repeat(64),
  revision: state === 'changed' ? 2 : 1,
  origin: 'chat',
  title: 'Resumo semanal de vendas',
  summary: 'Quando eu pedir o resumo da semana para a diretoria.',
  rules: [
    'Comece pelo total da semana e pela diferença para a semana anterior.',
    'Liste no máximo cinco pedidos fora do comum, com o motivo de cada um.',
    'Termine com uma pergunta clara para a diretoria decidir.',
    ...(state === 'changed' ? ['Envie sempre em uma página, sem anexos.'] : []),
  ],
}
const method = {
  id: 'b'.repeat(64),
  revision: 'r1',
  source: 'personal',
  sourceRevision: 1,
  title: proposal.title,
  origin: 'chat',
  text: proposal.rules.join('\n'),
  eligible: [],
  confirmed: [],
  unavailable: false,
  approved: false,
}
const known: Record<string, unknown> = {
  attachmentDirectoryPaths: [],
  memoryMethods: { paused: false, items: [method], tasks: [] },
}

Object.assign(window, {
  api: new Proxy(
    {
      methodProposals: async (_team: string, cmd: { kind: string }) => {
        if (cmd.kind === 'open') return { proposal }
        if (state === 'failed') throw new Error('offline')

        return { state: 'applied' }
      },
    } as Record<string, unknown>,
    {
      get: (target, key) =>
        typeof key !== 'string' || key === 'then'
          ? undefined
          : key in target
            ? target[key]
            : () => Promise.resolve(key in known ? known[key] : null),
    },
  ),
})

const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { Composer } = await import('../../src/components/agent/panel/Composer')
const { useMethodProposalDock } =
  await import('../../src/mexerica/method-proposal/useMethodProposalDock')
const { MemoryMethods } = await import('../../src/mexerica/methods/MemoryMethods')
const { t } = await import('../../src/i18n')

await import('../../src/index.css')

export function Chat() {
  const line = useMethodProposalDock({
    teamId: 'equipe',
    sessionId: 'exemplo',
    enabled: true,
    active: false,
  })

  return (
    <div className="mx-auto flex max-w-[720px] flex-col">
      <div className="flex flex-col gap-4 pb-6 text-[14.5px] leading-relaxed text-main">
        <div className="user-message-bubble ml-auto max-w-[80%] rounded-2xl px-4 py-2.5">
          Ficou ótimo. Faça sempre assim quando eu pedir o resumo da semana.
        </div>
        <p className="max-w-[90%]">
          Combinado. O resumo desta semana já está pronto: as vendas subiram 8% e há dois pedidos
          fora do comum para você olhar.
        </p>
      </div>
      <Composer
        onSend={() => true}
        onStop={() => undefined}
        modelSession={{ sessionId: 'exemplo', teamId: 'equipe' }}
        draftKey="exemplo"
        queued={line}
      />
    </div>
  )
}

export function Preview() {
  if (state === 'methods' || state === 'remove')
    return (
      <div className="mx-auto max-w-[720px] rounded-xl bg-surface-sheet p-8">
        <MemoryMethods teamId="equipe" />
      </div>
    )

  return <Chat />
}

const root = document.getElementById('root')
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

if (root)
  createRoot(root).render(
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <CurrentUserContext.Provider value={{ id: 'pessoa-exemplo' } as never}>
          <main className="min-h-screen bg-appBg p-8 text-primary">
            <Preview />
          </main>
        </CurrentUserContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>,
  )

const press = (label: string) =>
  [...document.querySelectorAll('button')].find((item) => item.textContent === label)?.click()

setTimeout(() => {
  if (state === 'failed' || state === 'remembered') press(t('Remember'))
  if (state === 'remove') press(t('Remove'))
}, 1200)

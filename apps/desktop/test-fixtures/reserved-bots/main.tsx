// Reserved Bots with made-up data, for screenshots:
// vite --config vite.reserved-bots-preview.config.mjs; ?theme=dark, ?lang=en,
// ?release=1 (the confirmation to release), ?oincognito=1 (the OIncognito dialog), ?exists=1 (with it: already created),
// ?off=1 (a Bot that already exists: the explanation, no switch).
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const BOT = 'a'.repeat(24)
let reserved = !params.get('off')
const known: Record<string, (...args: unknown[]) => unknown> = {
  apiUrlSync: () => 'https://exemplo.test',
  mexericaReservedOffer: () => true,
  mexericaReservedRead: () => reserved,
  mexericaReservedSet: (_team: unknown, _bot: unknown, release: unknown) => {
    reserved = !release

    return { reserved }
  },
  mexericaReservedArchived: () => [
    { sessionId: 'd'.repeat(24), title: 'Diário', archivedAt: '2026-12-01T10:00:00.000Z' },
  ],
  mexericaOincognitoPreview: () => ({
    plan: {
      name: 'OIncognito',
      reserved: true,
      instructions:
        'Você é o OIncognito. Guarde para si o que a pessoa conversa com você e não compartilhe com outros Bots.',
      permissions: 'auto-mode',
    },
    exists: Boolean(params.get('exists')),
    sessionId: params.get('exists') ? BOT : null,
  }),
}
const api = new Proxy(known, {
  get: (target, key: string) =>
    key === 'apiUrlSync'
      ? target[key]
      : (...args: unknown[]) => Promise.resolve().then(() => target[key]?.(...args) ?? null),
})

Object.assign(window, { api })
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
document.documentElement.setAttribute('data-mexerica-style', 'classic')
const { queryClient } = await import('../../src/lib/query/client')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { ReservedSection } = await import('../../src/mexerica/reserved-bots/ReservedSection')
const { ReservedArchived } = await import('../../src/mexerica/reserved-bots/ReservedArchived')
const { OIncognitoRow } = await import('../../src/mexerica/reserved-bots/OIncognitoRow')

function click(match: (button: HTMLButtonElement) => boolean, tries = 40) {
  const found = [...document.querySelectorAll('button')].find(match)

  if (found) found.click()
  else if (tries > 0) setTimeout(() => click(match, tries - 1), 100)
}

if (params.get('release'))
  click(
    (b) => b.textContent === 'Reservado para os outros Bots' || b.getAttribute('role') === 'switch',
  )
if (params.get('oincognito')) click((b) => b.textContent?.includes('OIncognito') ?? false)

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <CurrentUserContext.Provider value={{ id: 'u1' } as never}>
        <div className="fixed inset-0 flex bg-appBg text-main">
          <main className="m-2 flex-1 space-y-6 overflow-auto rounded-2xl border border-main bg-main p-8">
            <div className="max-w-xl space-y-6">
              <ReservedSection teamId="t1" bot={BOT} owned />
              <OIncognitoRow teamId="t1" onOpen={() => undefined} />
              <ReservedArchived teamId="t1" />
            </div>
          </main>
        </div>
      </CurrentUserContext.Provider>
    </ToastProvider>
  </QueryClientProvider>,
)

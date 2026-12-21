// Incognito beside a Bot's chat, with made-up data, for screenshots:
// vite --config vite.incognito-preview.config.mjs; ?theme=dark, ?lang=en,
// ?confirm=1 (a Bot on another computer, first time), ?fail=1 (unverified computer),
// ?fail=vault (this computer needs Vault setup), ?fail=unavailable (masked refusal),
// ?again=1 (with ?confirm=1: a device with no name whose code changes after it was shown).
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const fail = params.get('fail')

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const sealed: { role: 'user' | 'assistant'; text: string }[] = []
const failure = (code: string) =>
  new Error(
    `Error invoking remote method 'mexerica:privateCreate': __ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code })}`,
  )
const again = Boolean(params.get('again'))
let swapped = false
const known: Record<string, (...args: unknown[]) => unknown> = {
  apiUrlSync: () => 'https://exemplo.test',
  mexericaPrivateCapabilities: () => ({ privateRooms: true }),
  agentListConversations: (_team: unknown, options: unknown) => ({
    conversations:
      (options as { scope?: string; kind?: string }).scope === 'mine' &&
      !(options as { kind?: string }).kind
        ? [
            {
              sessionId: 'bot-1',
              runtimeId: 'local_u1_mac-1',
              lastActiveAt: '2026-12-18T12:00:00Z',
            },
          ]
        : [],
    nextCursor: null,
    hasMore: false,
  }),
  mexericaPrivateHost: () =>
    fail
      ? Promise.reject(
          failure(
            fail === 'vault'
              ? 'private_no_vault_device'
              : fail === 'unavailable'
                ? 'private_bot_unavailable'
                : 'private_no_host',
          ),
        )
      : {
          deviceId: 'mac-escritorio',
          name: again ? '' : 'Mac do escritório',
          fingerprint: swapped ? 'P3VN-6ZCE-1LYB-9GSU' : 'K7QF-2M9X-H4TD-8WRA',
          needsConfirmation: Boolean(params.get('confirm')),
        },
  mexericaPrivateCreate: () => {
    if (again && !swapped) {
      swapped = true

      return Promise.reject(failure('private_needs_confirmation'))
    }

    return { room: 'sala-exemplo' }
  },
  mexericaPrivateSend: (_room: unknown, text: unknown) => {
    sealed.push({ role: 'user', text: String(text) })
    setTimeout(
      () =>
        sealed.push({
          role: 'assistant',
          text: 'Claro. Para o reajuste, compare a inflação do ano com o seu histórico de entregas e leve dois números concretos para a conversa.',
        }),
      1500,
    )

    return { ok: true }
  },
  mexericaPrivateRead: (_room: unknown, after: unknown) => ({
    messages: sealed.slice(Number(after)),
    nextAfter: sealed.length,
    bad: 0,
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
const { IncognitoSidePanel, IncognitoToggle } =
  await import('../../src/mexerica/private-room/Incognito')

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <CurrentUserContext.Provider value={{ id: 'u1' } as never}>
        <div className="fixed inset-0 flex bg-appBg text-main">
          <main className="m-2 flex flex-1 flex-col overflow-hidden rounded-2xl border border-main bg-main">
            <div className="flex h-11 flex-shrink-0 items-center gap-2 border-b border-line-subtle pl-4 pr-3 text-[13px] font-medium text-main">
              <span className="flex-1">Bot Financeiro</span>
              <IncognitoToggle bot="bot-1" />
            </div>
            <div className="relative flex min-h-0 flex-1">
              <div className="flex flex-1 flex-col gap-4 p-8 text-[14px] text-main">
                <p className="user-message-bubble self-end rounded-2xl rounded-tr-md px-3.5 py-2">
                  Fecha o resumo das despesas de novembro?
                </p>
                <p>
                  Pronto: R$ 18.420 em novembro, 6% abaixo de outubro. Quer que eu envie para a
                  equipe?
                </p>
              </div>
              <IncognitoSidePanel teamId="t1" bot="bot-1" conversationId="chat-1" foreground />
            </div>
          </main>
        </div>
      </CurrentUserContext.Provider>
    </ToastProvider>
  </QueryClientProvider>,
)

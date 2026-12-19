// The Grok connection of a chat, with made-up data, for screenshots:
// vite --config vite.grok-bridge-preview.config.mjs; ?theme=dark, ?lang=en,
// ?state=setup (just connected, value offered once) | waiting (the chat with the hint) | seen | expired,
// and the routine that wakes Grok: bell-form (step 5 to fill) | bell-on | rung | missed (the chat or page).
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const state = params.get('state') ?? 'setup'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const channel = '33333333-3333-4333-8333-333333333333'
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
const link = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Grok',
  account: 'Grok',
  provider: 'Grok Bot' as const,
  activation: 'manual' as const,
  seenAt: state === 'setup' ? null : minutesAgo(2),
  expiresAt:
    state === 'expired' ? minutesAgo(5) : new Date(Date.now() + 30 * 86_400_000).toISOString(),
  renews: true,
  bell:
    state === 'bell-on' || state === 'rung' || state === 'missed'
      ? {
          configured: true as const,
          on: true,
          host: 'grok.com',
          state: state === 'bell-on' ? ('idle' as const) : state,
          notifiedAt: minutesAgo(1),
        }
      : { configured: false as const },
  conversations: [
    {
      channel,
      kind: 'direct' as const,
      waiting: state === 'waiting' || state === 'rung' || state === 'missed',
    },
  ],
}

Object.assign(window, {
  api: { apiUrlSync: () => 'https://api.exemplo.test', mexericaOpenBotSetup: async () => {} },
})
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
document.documentElement.setAttribute('data-mexerica-style', 'classic')
const { queryClient } = await import('../../src/lib/query/client')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { Preview } = await import('./Preview')
const { keepFreshCredential } = await import('../../src/mexerica/bot-bridge/freshCredential')

if (state === 'setup') keepFreshCredential(channel, 'x'.repeat(43))

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <Preview channel={channel} link={link} state={state} />
    </ToastProvider>
  </QueryClientProvider>,
)

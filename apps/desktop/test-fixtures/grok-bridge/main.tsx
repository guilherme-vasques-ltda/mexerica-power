// The Grok connection of a chat, with made-up data, for screenshots:
// vite --config vite.grok-bridge-preview.config.mjs; ?theme=dark, ?lang=en,
// ?state=setup (just connected, value offered once) | waiting (the chat with the hint) | seen | expired.
import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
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
    state === 'expired' ? minutesAgo(5) : new Date(Date.now() + 20 * 3_600_000).toISOString(),
  conversations: [{ channel, kind: 'direct' as const, waiting: state === 'waiting' }],
}

Object.assign(window, { api: { apiUrlSync: () => 'https://api.exemplo.test' } })
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
document.documentElement.setAttribute('data-mexerica-style', 'classic')
const { queryClient } = await import('../../src/lib/query/client')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { ExternalBotContext } = await import('../../src/mexerica/bot-bridge/ExternalBotContext')
const { ExternalBotHint } = await import('../../src/mexerica/bot-bridge/ExternalBotHint')
const { ExternalBotPage } = await import('../../src/mexerica/bot-bridge/ExternalBotPage')
const { keepFreshCredential } = await import('../../src/mexerica/bot-bridge/freshCredential')

if (state === 'setup') keepFreshCredential(channel, 'x'.repeat(43))

function Preview() {
  const [page, setPage] = useState(state !== 'waiting')

  return (
    <div className="fixed inset-0 flex bg-appBg text-main">
      <main className="m-2 flex flex-1 flex-col overflow-hidden rounded-2xl border border-main bg-main">
        <div className="flex h-11 flex-shrink-0 items-center gap-2 border-b border-line-subtle pl-4 pr-3 text-[13px] font-medium text-main">
          <span>Grok</span>
          <ExternalBotContext channel={channel} bots={[link]} onOpen={() => setPage(true)} />
        </div>
        {page ? (
          <ExternalBotPage
            teamId={'a'.repeat(24)}
            channel={channel}
            title="Grok"
            bots={[link]}
            refresh={() => Promise.resolve()}
            onClose={() => setPage(false)}
          />
        ) : (
          <div className="flex flex-1 flex-col justify-end gap-3 p-8 text-[14px]">
            <p className="user-message-bubble self-end rounded-2xl rounded-tr-md px-3.5 py-2">
              Resume as notícias de hoje sobre energia solar?
            </p>
            <div className="rounded-2xl border border-line-control bg-surface-raised p-3 text-tertiary">
              …
            </div>
            <ExternalBotHint />
          </div>
        )}
      </main>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <Preview />
    </ToastProvider>
  </QueryClientProvider>,
)

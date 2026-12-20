import { QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)
// Nothing leaves this page: no server is asked for anything.
Object.assign(window, { api: { apiUrlSync: () => 'https://exemplo.invalid' } })

const { queryClient } = await import('../../src/lib/query/client')
const { ChannelMessage } = await import('../../src/components/channels/ChannelPost')
const { SharedByBadge } = await import('../../src/components/sidebar/SharedByBadge')
const { Avatar } = await import('../../src/components/Avatar')
const { conversationOwnerName } = await import('../../src/components/agent/panel/conversationMeta')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const removed = { type: 'user', id: 'removed-1', displayName: 'Removed person', removed: true }
const bia = { type: 'user', id: 'bia', displayName: 'Bia Souza' }
const post = (id: string, sender: object, text: string, extra = {}) => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text }],
  metadata: { version: 1, source: 'nuphos', sentAt: '2026-12-01T12:00:00Z', sender, ...extra },
})
const posts = [
  post('p1', bia, 'Alguém revisou o orçamento de janeiro?'),
  post('p2', removed, 'Revisei ontem, deixei os comentários na planilha.'),
  post('p3', removed, 'Faltou só a parte de viagens.'),
  post('p4', bia, 'Obrigada! Vou fechar hoje.', {
    replyTo: {
      id: 'p3',
      authorName: 'Removed person',
      text: 'Faltou só a parte de viagens.',
      removed: true,
    },
  }),
]
const links = { renderLink: (_: string, children: React.ReactNode) => children, channelId: 'c1' }
const owner = { id: 'removed-1', name: 'Removed person', email: '', removed: true as const }

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <div className="min-h-screen bg-main p-6 text-main" style={{ width: 640 }}>
      <div className="mb-4 flex items-center gap-3 rounded-lg border border-line px-3 py-2">
        <div className="relative">
          <Avatar
            name={conversationOwnerName({ owner } as never)}
            removed
            size={28}
            className="rounded-full"
          />
        </div>
        <span className="text-[13px]">{conversationOwnerName({ owner } as never)}</span>
        <span className="relative ml-auto h-6 w-6 rounded-md bg-surface-hover">
          <SharedByBadge owner={owner} />
        </span>
      </div>
      <div className="flex flex-col gap-3">
        {posts.map((message, index) => (
          <ChannelMessage
            key={message.id}
            message={message as never}
            at={Date.parse('2026-12-01T12:00:00Z')}
            first={index === 0 || posts[index - 1]!.metadata.sender !== message.metadata.sender}
            fresh={false}
            viewerId="viewer"
            teamId="team"
            links={links}
            onOpenBot={() => {}}
          />
        ))}
      </div>
    </div>
  </QueryClientProvider>,
)

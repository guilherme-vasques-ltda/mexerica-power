// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of a reply cut at its length limit, on a made-up conversation:
// ?theme=light|dark, ?style=classic, ?lang=<locale> and ?empty=1 for a cut before any text.
import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import { AssistantMessage } from '../../src/components/agent/panel/AssistantMessage'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { queryClient } from '../../src/lib/query/client'
import { continueReply, ContinueReplyContext } from '../../src/mexerica/cut-reply/continueReply'

import type { Message } from '../../src/components/agent/panel/model'

const params = new URLSearchParams(location.search)
const urdu = params.get('lang') === 'ur'
const NOW = Date.UTC(2026, 11, 22, 12, 6)

Object.assign(window, { api: { agentNotifyStopped: () => Promise.resolve() } })
if (urdu) document.documentElement.dir = 'rtl'

const said = (id: string, role: 'user' | 'assistant', parts: Message['parts']): Message => ({
  id,
  role,
  createdAt: NOW - 60_000,
  parts,
})

const cut = said('a1', 'assistant', [
  ...(params.has('empty')
    ? []
    : [
        {
          type: 'text' as const,
          text: '**Plano de lançamento da loja**\n\n1. Fotos: trocar as 12 fotos da vitrine até sexta.\n2. Frete: publicar a tabela nova para o Sul e o Sudeste.\n3. Avisos: mandar o e-mail para quem comprou em novembro, com o cupom de',
        },
      ]),
  {
    type: 'turn-interrupted',
    id: 'a1:reply-cut',
    reason: 'error',
    code: 'reply_cut',
    message: urdu
      ? 'جواب لمبائی کی حد تک پہنچنے کی وجہ سے بیچ میں کٹ گیا۔'
      : 'A resposta foi cortada porque chegou ao limite de tamanho.',
    createdAt: '2026-12-22T12:05:00Z',
    continueWith: 'Continue a sua última resposta de onde ela foi cortada.',
  },
])

export function Chat() {
  const [messages, setMessages] = useState([
    said('u1', 'user', [{ type: 'text', text: 'Escreva o plano completo de lançamento da loja.' }]),
    cut,
  ])
  const next = continueReply({ messages, readOnly: false, streaming: false }, (text) => {
    setMessages((now) => [
      ...now,
      said(`u${String(now.length)}`, 'user', [{ type: 'text', text }]),
      said(`a${String(now.length)}`, 'assistant', [
        { type: 'text', text: '10% que vale até 31 de dezembro.' },
      ]),
    ])
  })

  return (
    <ContinueReplyContext.Provider value={next}>
      <main className="mx-auto min-h-screen max-w-[680px] space-y-4 bg-appBg px-6 py-6 text-main">
        {messages.map((message, index) =>
          message.role === 'user' ? (
            <div
              key={message.id}
              className="ms-auto w-fit max-w-[80%] rounded-2xl bg-surface-sunken px-3.5 py-2 text-[14px]"
            >
              {message.parts.map((part) => (part.type === 'text' ? part.text : ''))}
            </div>
          ) : (
            <AssistantMessage
              key={message.id}
              message={message}
              streaming={false}
              now={NOW}
              isLatestReply={index === messages.length - 1}
            />
          ),
        )}
      </main>
    </ContinueReplyContext.Provider>
  )
}

const root = document.getElementById('root')

if (root)
  createRoot(root).render(
    <ThemeProvider isolated>
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext.Provider
          value={{ id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' }}
        >
          <Chat />
        </CurrentUserContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>,
  )

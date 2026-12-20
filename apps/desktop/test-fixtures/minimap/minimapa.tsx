// Preview of the mini-map with fictional data: conversation or document, open card,
// light or dark theme. Nothing here talks to a server.
import { useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'

import type { Message } from '../../src/components/agent/panel/model'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const mode = params.get('mode') === 'document' ? 'document' : 'conversation'
const startOpen = params.has('open')

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const { ContentMinimap } = await import('../../src/mexerica/minimap/ContentMinimap')
const { MessageResponse } = await import('../../src/components/agent/MessageResponse')
const { ARTIFACT_DOCUMENT_TYPE } =
  await import('../../src/components/agent/artifacts/artifactTypography')

await import('@fontsource-variable/nunito')
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const REQUESTS = [
  {
    id: 'u1',
    title: 'Revisar o preço dos cartões da vitrine',
    reply:
      'Os cartões agora mostram o preço atualizado e o aviso de último estoque quando restam menos de três peças.',
  },
  {
    id: 'u2',
    title: 'Confirmar as fotos com a Bia',
    reply: 'Ficou combinado trocar as fotos antigas pelas novas na segunda-feira de manhã.',
  },
  {
    id: 'u3',
    title: 'Testar a finalização da compra no celular',
    reply:
      'A compra completa em dois passos no celular, sem erro de validação e com o resumo do pedido correto.',
  },
  {
    id: 'u4',
    title: 'Preparar o resumo da entrega para a equipe',
    reply:
      'O resumo separa o que mudou, por que mudou, a ordem sugerida de revisão e o que ainda falta testar.',
  },
]

const DOCUMENT = `## O que muda

A vitrine nova mostra o preço e o estoque juntos no cartão de produto.

## Passos

1. Ajustar a lista de produtos
2. Revisar o texto dos botões
3. Testar no celular

## O que ainda falta

- Confirmar as fotos com a Bia
- Publicar para teste`

const MESSAGES = REQUESTS.map((request) => ({
  id: request.id,
  role: 'user',
  parts: [{ type: 'text', text: request.title }],
})) as Message[]

function ConversationPreview() {
  const scrollRef = useRef<HTMLDivElement>(null)

  return (
    <div className="relative flex h-[720px] w-full max-w-[1080px] flex-col overflow-hidden rounded-2xl border border-line-control bg-main">
      <header className="flex items-center justify-between border-b border-line-control/60 px-6 py-4">
        <div>
          <p className="text-[14px] font-semibold text-main">Vitrine da Loja da Ana</p>
          <p className="text-[12px] text-tertiary">Conversa com a equipe</p>
        </div>
        <span className="text-[12px] text-tertiary">4 pedidos</span>
      </header>
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          style={{ overflowY: 'auto' }}
          className="h-full overflow-y-auto scrollbar-thin"
        >
          <div className="mx-auto w-full max-w-[720px] space-y-8 px-6 py-6">
            {REQUESTS.map((request) => (
              <div key={request.id} data-message-id={request.id} className="space-y-3">
                <p className="ms-auto w-fit max-w-[80%] rounded-2xl bg-surface-sunken px-4 py-2.5 text-[14px] leading-snug text-main">
                  {request.title}
                </p>
                <p className="text-[14px] leading-[1.75] text-main">{request.reply}</p>
              </div>
            ))}
          </div>
        </div>
        <ContentMinimap mode="conversation" messages={MESSAGES} scrollRef={scrollRef} />
      </div>
    </div>
  )
}

function DocumentPreview() {
  return (
    <div className="flex h-[720px] w-full max-w-[1080px] flex-col overflow-hidden rounded-2xl border border-line-control bg-main">
      <header className="flex items-center justify-between border-b border-line-control/60 px-6 py-4">
        <div>
          <p className="text-[14px] font-semibold text-main">Plano da vitrine</p>
          <p className="text-[12px] text-tertiary">Entregável do projeto Loja da Ana</p>
        </div>
      </header>
      <div style={{ overflowY: 'auto' }} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        <ContentMinimap mode="document" content={DOCUMENT} />
        <article className="mx-auto w-full max-w-[72ch] px-8 pb-16 pt-10">
          <MessageResponse className={ARTIFACT_DOCUMENT_TYPE} disableRawHtml>
            {DOCUMENT}
          </MessageResponse>
        </article>
      </div>
    </div>
  )
}

export function Preview() {
  useEffect(() => {
    if (!startOpen) return
    const timer = window.setTimeout(() => {
      document.querySelector<HTMLElement>('[data-minimap-trigger]')?.click()
    }, 120)

    return () => window.clearTimeout(timer)
  }, [])

  return (
    <div className="flex min-h-screen items-center justify-center bg-appBg p-6 text-main">
      {mode === 'document' ? <DocumentPreview /> : <ConversationPreview />}
    </div>
  )
}

createRoot(document.getElementById('root') ?? document.body).render(<Preview />)

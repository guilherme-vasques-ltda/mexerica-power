// The text to copy and the list of situations in a Bot's reply, with fictitious data:
// ?theme=light|dark, ?style=classic, ?locale=pt-BR|ur and ?old=1 for an app without the cards.
import '@fontsource-variable/nunito'

import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.clear()
localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
if (params.get('style') === 'classic') localStorage.setItem('mexerica.style', 'classic')
document.documentElement.classList.toggle('light', theme === 'light')

Object.assign(window, { api: { appSetNativeTheme: () => Promise.resolve() } })

const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { toMarkdown } = await import('@mexerica/chat-ui')
const { applyStyle, readStyle } = await import('../../src/mexerica/theme/style')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { MessageResponse } = await import('../../src/components/agent/MessageResponse')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
applyStyle(readStyle())

const DRAFT = {
  v: 1,
  type: 'message-draft',
  props: {
    to: 'ana.souza@exemplo.com',
    subject: 'Proposta da Padaria Exemplo',
    body: 'Oi, Ana! Tudo bem?\n\nSegue a proposta que combinamos na terça. O prazo de entrega é de 10 dias, e o valor vale até o fim do mês.\n\nSe estiver tudo certo, me responda por aqui que eu já reservo a data.\n\nAbraço,\nBruno',
  },
} as const
const LIST = {
  v: 1,
  type: 'status-list',
  props: {
    title: 'Envio das notas de dezembro',
    items: [
      { label: 'Loja Centro', status: 'done' },
      { label: 'Loja Norte', status: 'waiting', detail: 'Falta a aprovação da Carla' },
      { label: 'Loja Sul', status: 'failed', detail: 'O site da prefeitura recusou a senha' },
      { label: 'Loja Leste', status: 'done' },
      { label: 'Loja Oeste', status: 'done' },
    ],
  },
} as const

const shown = (block: typeof DRAFT | typeof LIST) =>
  params.get('old')
    ? toMarkdown(block as never)
    : `\`\`\`mexerica-ui\n${JSON.stringify(block)}\n\`\`\``

createRoot(document.getElementById('root') as HTMLElement).render(
  <QueryClientProvider client={new QueryClient()}>
    <ThemeProvider>
      <main className="min-h-screen bg-surface-sheet p-6">
        <div className="mx-auto flex max-w-[640px] flex-col gap-4 text-[14.5px] leading-relaxed text-main">
          <div className="user-message-bubble ml-auto max-w-[80%] rounded-2xl px-4 py-2.5">
            Escreva o e-mail da proposta e me diga como está o envio das notas.
          </div>
          <MessageResponse visualize>
            {`Escrevi o e-mail:\n\n${shown(DRAFT)}\n\nE o envio das notas está assim:\n\n${shown(LIST)}`}
          </MessageResponse>
        </div>
      </main>
    </ThemeProvider>
  </QueryClientProvider>,
)

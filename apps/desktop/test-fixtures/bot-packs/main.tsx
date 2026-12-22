// Settings > a Bot's "Connections and skills" with made-up data, for screenshots:
// vite --config vite.bot-packs-preview.config.mjs, then ?theme=dark, ?lang=en, ?empty=1, ?old=1 (an older server).
import '@fontsource-variable/nunito'

import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const packs = params.get('empty')
  ? []
  : [
      {
        id: 'mcp:a',
        kind: 'mcp',
        name: 'crm-vendas',
        description: 'Ferramentas do CRM',
        state: 'always',
      },
      {
        id: 'mcp:b',
        kind: 'mcp',
        name: 'financeiro',
        description: 'Notas e cobranças',
        state: 'catalog',
      },
      {
        id: 'mcp:c',
        kind: 'mcp',
        name: 'estoque',
        description: 'Consulta de estoque',
        state: 'off',
      },
      {
        id: 'mcp:d',
        kind: 'mcp',
        name: 'agenda',
        description: 'Compromissos e prazos',
        state: 'catalog',
      },
      {
        id: 'mcp:e',
        kind: 'mcp',
        name: 'contatos',
        description: 'Clientes e fornecedores',
        state: 'always',
      },
    ]
const otherPacks = params.get('empty')
  ? []
  : [
      {
        id: 'plugin:f',
        kind: 'plugin',
        name: 'Notion Marketing',
        description: '',
        state: 'catalog',
      },
      { id: 'connector:g', kind: 'connector', name: 'Titanos', description: '', state: 'always' },
      { id: 'skill:h', kind: 'skill', name: 'notas-de-versao', description: '', state: 'off' },
    ]
const request = (_method: string, path: string) =>
  path.endsWith('/capabilities')
    ? params.get('old')
      ? { ok: false, status: 404 }
      : { ok: true, body: { botPacks: { version: 1 } } }
    : { ok: true, body: { packs, otherPacks } }

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)
Object.assign(window, {
  api: {
    mexericaBotPacksRequest: (...args: [string, string]) => Promise.resolve(request(...args)),
  },
})
await import('../../src/index.css')
const { queryClient } = await import('../../src/lib/query/client')
const { BotPacksSection } = await import('../../src/mexerica/bot-packs/BotPacksSection')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <CurrentUserContext.Provider value={{ id: 'u1' } as never}>
        <div className="flex min-h-screen justify-end bg-main text-main">
          <aside className="flex w-[440px] flex-col gap-3 border-l border-main px-3.5 py-3">
            <BotPacksSection teamId="t1" bot="b1" owned />
          </aside>
        </div>
      </CurrentUserContext.Provider>
    </ToastProvider>
  </QueryClientProvider>,
)

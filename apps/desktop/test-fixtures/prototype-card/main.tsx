// A Bot's page in the chat with made-up data: vite --config vite.prototype-card-preview.config.mjs
// ?theme=dark, ?lang=en, ?state=saved|missing|other. Nothing leaves this page.
import '@fontsource-variable/nunito'

import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type { Message } from '../../src/components/agent/panel/model'
import type { ToolPart } from '../../src/components/agent/panel/parts'
import type { BotStorageOp } from '../../src/mexerica/files/contract'

const params = new URLSearchParams(location.search)
const state = params.get('state') ?? 'saved'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
document.documentElement.classList.add(params.get('theme') === 'dark' ? 'dark' : 'light')

const row = (name: string) =>
  `<li><b>${name}</b><button class=a>Continua</button><button class=b>Depois</button></li>`
const content = `<!doctype html><style>body{font:28px system-ui;margin:0;padding:48px 64px;background:#faf8f2;color:#1f3a34}
h1{margin:0 0 28px;font-size:52px}ul{list-style:none;margin:0;padding:0;display:grid;gap:14px}
li{display:flex;gap:14px;align-items:center;background:#fff;border-radius:16px;padding:20px 28px}b{flex:1}
button{font:inherit;border:0;border-radius:99px;padding:10px 28px}.a{background:#d9f0dd}.b{background:#fbeac8}</style>
<h1>Prioridades do trimestre</h1><ul>${['Busca por projeto', 'Calendário da equipe', 'Alertas por e-mail'].map(row).join('')}</ul>`
const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))
const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
const calls: unknown[] = []
let versions = state === 'missing' ? [] : [{ version: 1, sha256 }]

const known: Record<string, (...args: never[]) => unknown> = {
  apiUrlSync: () => 'https://paginas.exemplo.test',
  mexericaStorageCapabilities: async () => ({ botStorage: true, shared: false, quota: false }),
  mexericaBotStorage: async (_team: string, _bot: string, op: BotStorageOp) => {
    calls.push(op.kind)
    if (op.kind === 'savePage') versions = [{ version: 1, sha256 }]

    return versions
  },
  mexericaBotPageLink: async (...args: unknown[]) => {
    calls.push(args)

    return 'https://paginas.exemplo.test/mexerica-storage/objects/abc'
  },
}

Object.assign(window, {
  fixtureCalls: calls,
  api: new Proxy(known, {
    get: (target, name: string) => target[name] ?? (() => Promise.resolve(null)),
  }),
})
await import('../../src/index.css')
const { queryClient } = await import('../../src/lib/query/client')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { ArtifactToolPart } = await import('../../src/components/agent/artifacts/ArtifactCard')
const { usePublishSessionArtifacts } =
  await import('../../src/components/agent/artifacts/useSessionArtifacts')

const output = { drive: { botId: 'b1', result: 'Saved in your Drive as version 1.' } }
const part = {
  type: 'tool',
  toolName: 'render_artifact',
  toolCallId: 'call-1',
  state: 'output-available',
  input: { artifactId: 'prioridades', title: 'Prioridades do trimestre', kind: 'html', content },
  output: state === 'other' ? {} : output,
} as unknown as ToolPart
const messages = [{ id: 'm1', role: 'assistant', parts: [part] }] as unknown as Message[]

export function Chat() {
  usePublishSessionArtifacts('chat-1', messages)

  return (
    <ArtifactToolPart
      part={part}
      now={0}
      teamId="t1"
      onOpen={(href) => {
        calls.push(href)

        return true
      }}
    />
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <CurrentUserContext.Provider value={{ id: 'u1' } as never}>
        <main className="min-h-screen bg-surface-sheet p-8 text-main">
          <div className="mx-auto flex max-w-[640px] flex-col gap-4 text-[14.5px]">
            <div className="user-message-bubble ml-auto max-w-[80%] rounded-2xl px-4 py-2.5">
              Monte um painel para decidir o que entra no próximo trimestre.
            </div>
            <p className="m-0">O painel está pronto.</p>
            <Chat />
          </div>
        </main>
      </CurrentUserContext.Provider>
    </ToastProvider>
  </QueryClientProvider>,
)

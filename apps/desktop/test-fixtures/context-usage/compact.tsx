// `/compact` in the real composer, with a made-up server. ?result= picks what it answers and
// ?error= the code it refuses with; ?chat= is bot, job or new.
import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { CompactionResult } from '../../shared/mexerica/compact'
import type { UserInfo } from '../../src/types'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', 'pt-BR')
const theme = params.get('theme') ?? 'light'

localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { queryClient } = await import('../../src/lib/query/client')
const { Composer } = await import('../../src/components/agent/panel/Composer')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')

await import('../../src/index.css')

const calls: unknown[][] = []

Object.assign(window, {
  compactCalls: calls,
  api: new Proxy(
    {
      getPathForFile: () => '',
      savePastedAttachments: () => Promise.resolve(['/home/u/print.png']),
      mexericaCompact: async (...args: unknown[]) => {
        calls.push(args)
        await new Promise((resolve) => setTimeout(resolve, 600))
        const code = params.get('error')

        if (code) throw new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code })}`)

        return {
          results: [
            {
              sessionId: 'bot',
              title: 'Bot',
              result: (args[2]
                ? 'renewed'
                : (params.get('result') ?? 'compacted')) as CompactionResult,
              renewal: 'signed',
            },
          ],
        }
      },
    } as Record<string, unknown>,
    {
      get: (known, name) =>
        Reflect.get(known, name) ??
        (String(name).startsWith('on') ? () => () => {} : async () => null),
    },
  ),
})

export function Preview() {
  const [sent, setSent] = useState<string[]>([])
  const kind = params.get('chat') ?? 'bot'

  return (
    <main className="mx-auto flex h-screen max-w-3xl flex-col justify-between bg-appBg p-6 text-main">
      <div className="space-y-4 text-sm">
        <h1 className="text-lg font-semibold">Planejamento do guia (simulação)</h1>
        <p>Vamos manter o título e revisar o subtítulo.</p>
        <p>Combinado. Posso continuar pelo rascunho mais recente.</p>
        {sent.map((text, i) => (
          <p
            key={i}
            data-bubble=""
            className="ml-auto w-fit rounded-xl bg-surface-sunken px-3 py-2"
          >
            {text}
          </p>
        ))}
      </div>
      <Composer
        onSend={(text) => {
          setSent((all) => [...all, text])

          return true
        }}
        onStop={() => {}}
        newChat={kind === 'new'}
        mentionScope={{ teamId: 'team', ...(kind === 'new' ? {} : { sessionId: 'chat' }) }}
      />
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider value={{ id: 'example' } as UserInfo}>
      <ToastProvider>
        <Preview />
      </ToastProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)

import { QueryClientProvider } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import type {
  SummaryLimits,
  SummaryOffer,
  SummaryTarget,
} from '../../shared/mexerica/openai-background-summary'
import type { UserInfo } from '../../src/types'

const params = new URLSearchParams(location.search)
const theme = params.has('dark') ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', 'pt-BR')
document.documentElement.classList.add(theme)
if (params.has('classic')) document.documentElement.dataset.mexericaStyle = 'classic'

const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { queryClient } = await import('../../src/lib/query/client')
const { useComposerSlashCommands } =
  await import('../../src/components/agent/panel/useComposerSlashCommands')
const { DEFAULT_AUTO_COMPACTION } = await import('../../shared/mexerica/auto-compaction')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

let settings: SummaryLimits | null = params.has('ready')
  ? { prepareAt: 150_000, applyAt: 200_000 }
  : null
const offer = (): SummaryOffer => ({
  maxApplyAt: 920_000,
  limits: settings,
  phase: !settings ? 'off' : params.has('ready') ? 'ready' : 'waiting',
})

Object.assign(window, {
  api: {
    atlasListTeamMembers: async () => [
      { id: 'example', role: params.has('viewer') ? 'VIEWER' : 'ADMINISTRATOR' },
    ],
    mexericaReadAutoCompaction: async () =>
      params.has('legacy')
        ? null
        : {
            ...DEFAULT_AUTO_COMPACTION,
            automatic: true,
            priceStep: { above: 272_000, compactAt: 240_000, minWindow: 272_001 },
          },
    mexericaBackgroundSummary: async () => (params.has('unsupported') ? null : offer()),
    mexericaSaveBackgroundSummary: async (_target: SummaryTarget, limits: SummaryLimits | null) => {
      if (limits && !window.confirm('Simulação: autorizar o preparo de resumos?')) return offer()
      settings = limits

      return offer()
    },
  },
})

export function Preview() {
  const editor = useRef<HTMLDivElement>(null)
  const composing = useRef(false)
  const [sent, setSent] = useState('')
  const slash = useComposerSlashCommands(editor, composing, () => {}, undefined, {
    teamId: 'example-team',
    sessionId: 'example-chat',
    runtimeId: 'local_example_pc_mexerica-engine_engine-12345678-1234-1234-1234-123456789abc',
    model: 'gpt-6.2-sol',
    modelLimit: params.has('unsupported') ? 200_000 : 1_050_000,
    commands: [{ name: 'compact', description: 'Gerar um resumo agora' }],
  })

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-between bg-appBg p-6 text-main">
      <div className="space-y-5 text-sm">
        <h1 className="text-lg font-semibold">Planejamento do guia</h1>
        <p>Vamos manter o título e revisar o subtítulo.</p>
        <p>Combinado. Posso continuar pelo rascunho mais recente.</p>
        {sent && <p role="status">Enviado na simulação: {sent}</p>}
      </div>
      <div className="composer-surface space-y-2 rounded-2xl border border-line-control bg-surface-raised p-3">
        <div
          ref={editor}
          role="textbox"
          aria-label="Mensagem"
          contentEditable
          className="min-h-12 outline-none focus-visible:outline-line-focus"
          onInput={slash.onInput}
          onKeyDown={(event) => {
            if (slash.onKeyDown(event) || event.key !== 'Enter') return
            event.preventDefault()
            setSent(editor.current?.textContent ?? '')
            if (editor.current) editor.current.textContent = ''
          }}
        />
        {slash.ui}
      </div>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider value={{ id: 'example' } as UserInfo}>
      <Preview />
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)

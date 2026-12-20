// Preview of the artifact viewer's document mini-map with fictional data: light or dark theme.
import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'

import type { ArtifactVersion } from '../../src/components/agent/artifacts/artifactPayload'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const startOpen = params.has('open')

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const apiCall = () => Promise.resolve({})

Object.defineProperty(window, 'api', {
  configurable: true,
  value: new Proxy({}, { get: () => apiCall }),
})

const DOCUMENT = `## O que muda

A vitrine nova mostra o preço e o estoque juntos no cartão de produto.

## Passos

1. Ajustar a lista de produtos
2. Revisar o texto dos botões
3. Testar no celular

## O que ainda falta

- Confirmar as fotos com a Bia
- Publicar para teste`

const ARTIFACT_ID = 'plano-da-vitrine'
const SESSION_ID = 'demo-artifact-chat'

const { publishSessionArtifacts } = await import('../../src/lib/sessionArtifacts')
const { WorkspaceTabContext } = await import('../../src/hooks/useWorkspaceTab')
const { ArtifactView } = await import('../../src/views/ArtifactView')

await import('@fontsource-variable/nunito')
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const line: ArtifactVersion[] = [
  {
    artifactId: ARTIFACT_ID,
    title: 'Plano da vitrine',
    kind: 'markdown',
    content: DOCUMENT,
    toolCallId: 'call-1',
    version: 1,
  },
]

publishSessionArtifacts(Symbol('artifact preview'), SESSION_ID, new Map([[ARTIFACT_ID, line]]))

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
      <div className="flex h-[720px] w-full max-w-[1080px] flex-col overflow-hidden rounded-2xl border border-line-control bg-main">
        <header className="flex items-center justify-between border-b border-line-control/60 px-6 py-4">
          <div>
            <p className="text-[14px] font-semibold text-main">Plano da vitrine</p>
            <p className="text-[12px] text-tertiary">Artefato da conversa</p>
          </div>
        </header>
        <WorkspaceTabContext.Provider
          value={{
            conversationId: SESSION_ID,
            tabId: 'tab',
            refreshKey: 0,
            pollTick: 0,
            isActive: true,
          }}
        >
          <ArtifactView teamId="demo" artifactId={ARTIFACT_ID} onAskAgent={() => null} />
        </WorkspaceTabContext.Provider>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root') ?? document.body).render(<Preview />)

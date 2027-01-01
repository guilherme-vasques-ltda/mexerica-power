import { QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { api } from './wiki-api'
import { P, TEAM, estado, pageParam, view } from './wiki-common'
import { baseProject, tasks } from './wiki-history'
import { initialDoc } from './wiki-states'

import type { ServerProject } from '../../src/mexerica/projects/contract'

Object.assign(window, { api })
const { queryClient } = await import('../../src/lib/query/client')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { ProjectWikiScreen } = await import('../../src/mexerica/projects-area/wiki/WikiScreen')
const { WikiSettings } = await import('../../src/mexerica/projects-area/wiki/WikiSettings')
const { wikiPlaceOf } = await import('../../src/mexerica/projects-area/wiki/address')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
await import('../../src/mexerica/projects-area/projects-area.css')
await import('../../src/mexerica/projects-area/wiki/wiki.css')

const initialFilter = () => {
  if (view === 'home') return `${P}/book`
  if (view === 'map') return `${P}/book/_map`
  if (view === 'changes') return `${P}/book/_changes`
  if (view === 'notes') return `${P}/book/_notes`
  if (['vazio', 'escrevendo', 'falhou', 'desligado', 'semacesso', 'carregando'].includes(estado))
    return `${P}/book`
  if (view === 'page') return `${P}/book/${pageParam ?? 'o-que-e-agente'}`

  return `${P}/book/${pageParam ?? 'o-que-e-agente'}`
}
const initialPlace = wikiPlaceOf(initialFilter()) ?? { projectId: P, view: 'home' as const }
const initialDocValue = initialDoc()
const project: ServerProject = { ...baseProject, canEdit: initialDocValue.canEdit }

export function App() {
  const [place, setPlace] = useState(initialPlace)

  useEffect(() => {
    const onOpen = (event: Event) => {
      const href = (event as CustomEvent<string>).detail
      const path = new URL(href, location.href).pathname
      const mark = path.indexOf('/book')

      if (mark < 0) return
      const next = wikiPlaceOf(`${P}${path.slice(mark)}`)

      if (next) setPlace(next)
    }

    window.addEventListener('nuphos:open-in-app', onOpen)

    return () => window.removeEventListener('nuphos:open-in-app', onOpen)
  }, [])

  if (estado === 'config')
    return (
      <div className="min-h-screen bg-surface-sheet px-6 py-7">
        <WikiSettings teamId={TEAM} projectId={P} />
      </div>
    )

  return (
    <div className="h-screen bg-surface-canvas p-2">
      <ProjectWikiScreen
        teamId={TEAM}
        userId="ana"
        project={project}
        place={place}
        tasks={tasks}
        onOpenConversation={() => {}}
        onOpenTask={() => {}}
        onLeave={() => {}}
        onOpenSettings={() => {}}
        onOpenNote={() => {}}
        onAsk={() => {}}
      />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider
      value={{ id: 'ana', name: 'Ana', username: 'ana', email: 'ana@example.invalid' }}
    >
      <ToastProvider>
        <App />
      </ToastProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)

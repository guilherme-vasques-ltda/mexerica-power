// Run from apps/desktop with pnpm exec vite --config vite.motion-preview.config.mjs
// ?theme=dark, ?style=classic, ?owner=0, ?installed=0 or ?readonly=1.
import '@fontsource-variable/nunito'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
document.documentElement.classList.toggle('light', theme === 'light')
if (params.get('style') === 'classic')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
const { project } = await import('./project')
const { api, channelId, teamId, user } = await import('./sample')

Object.assign(window, { api })
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
await import('../../src/mexerica/theme/rtl.css')
await import('../../src/mexerica/chat/composer-emphasis.css')
const { queryClient } = await import('../../src/lib/query/client')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { ExampleProject } = await import('../../src/mexerica/motion/exampleContext')
const { ChannelPane } = await import('../../src/components/channels/ChannelPane')
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider isolated>
      <ToastProvider>
        <CurrentUserContext.Provider value={user}>
          <main className="flex h-full min-w-0 flex-col bg-surface-sheet text-main">
            <ExampleProject.Provider value={project}>
              <ChannelPane
                teamId={teamId}
                channelId={channelId}
                user={user}
                dockOpen={false}
                onOpenSession={() => {}}
              />
            </ExampleProject.Provider>
            <footer className="bg-surface-panel px-4 py-1 text-center text-xs text-tertiary">
              Teste local · Respostas simuladas · Sem envio externo
            </footer>
          </main>
        </CurrentUserContext.Provider>
      </ToastProvider>
    </ThemeProvider>
  </QueryClientProvider>,
)

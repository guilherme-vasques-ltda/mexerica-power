import '@fontsource-variable/nunito'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { cloudFixture } from './scenarios'

const params = new URLSearchParams(location.search)
const light = params.get('theme') === 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'en')
localStorage.setItem('atlas.theme', light ? 'light' : 'dark')
document.documentElement.classList.toggle('light', light)
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (params.get('style') === 'classic') document.documentElement.dataset.mexericaStyle = 'classic'

const { queryClient } = await import('../../src/lib/query/client')
const { BoxSection } = await import('../../src/views/settings/BoxSection')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { WorkspaceTabContext } = await import('../../src/hooks/useWorkspaceTab')
const { preview, list } = cloudFixture(params)

Object.assign(window, {
  api: {
    boxListDevices: async () => list,
    localRuntimeGetState: async () => null,
    onLocalRuntimeState: () => () => {},
  },
})

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider
      value={{ id: 'fixture', name: 'Demo', username: 'demo', email: 'demo@example.test' }}
    >
      <WorkspaceTabContext.Provider
        value={{ isActive: true, tabId: 'fixture', refreshKey: 0, pollTick: 0 }}
      >
        <main className="min-h-screen bg-appBg p-4 text-main md:p-8">
          <div className="mx-auto max-w-2xl">
            <BoxSection
              teamId="fixture-team"
              instances={[]}
              onSelect={() => {}}
              canCreate
              cloudFixture={preview}
            />
          </div>
        </main>
      </WorkspaceTabContext.Provider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)

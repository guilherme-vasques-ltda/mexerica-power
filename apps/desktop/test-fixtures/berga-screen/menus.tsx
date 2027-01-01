// ?scene=header-menu|plus-menu|ai-menu: Berga's chat with the real header, transcript and box.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { WorkspaceAgentPane } from '../../src/app/workspace/WorkspaceAgentPane'
import { setStorageAccount } from '../../src/app/accountStorage'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { rememberOpenedConversation } from '../../src/lib/openedConversation'
import { queryClient } from '../../src/lib/query/client'
import { setBergaScreen } from '../../src/mexerica/berga/screen/preference'
import { startClockPreference } from '../../src/mexerica/clock-format/preference'

import type { WorkspaceController } from '../../src/app/workspace/useWorkspaceController'
import type { UserInfo } from '../../src/types'

startClockPreference(localStorage.getItem('nuphos.locale') ?? 'pt-BR')
setStorageAccount('me@preview')
setBergaScreen('team', 'me', true)
rememberOpenedConversation({
  sessionId: 'berga',
  berga: true,
  messages: [],
} as unknown as Parameters<typeof rememberOpenedConversation>[0])

const user = { id: 'me', name: 'Ana' } as UserInfo
const noop = () => {}
const ws = new Proxy(
  { selectedSessionId: 'berga', workspaceActions: { toggleDock: noop }, mainPageOpen: false },
  { get: (known, key) => (key in known ? known[key as keyof typeof known] : undefined) },
) as unknown as WorkspaceController

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <QueryClientProvider client={queryClient}>
      <CurrentUserContext.Provider value={user}>
        <div className="flex bg-surface" style={{ height: '100vh', padding: '52px 8px 8px 324px' }}>
          <div
            data-workspace-split-pane="preview"
            className="relative flex min-w-0 flex-1 overflow-hidden bg-surface-sheet"
            style={{ borderRadius: 12 }}
          >
            <WorkspaceAgentPane ws={ws} teamId="team" user={user} />
            <button type="button" className="workspace-dock-toggle" aria-pressed="false">
              ▢
            </button>
          </div>
        </div>
      </CurrentUserContext.Provider>
    </QueryClientProvider>
  </ThemeProvider>,
)

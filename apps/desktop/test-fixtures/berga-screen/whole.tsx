// ?scene=three|forty: the whole window of Berga's new screen, its three parts together. The real
// top bar, sidebar, chat and tower over made-up data; &screen=off shows today's.
import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import { setStorageAccount } from '../../src/app/accountStorage'
import { createSidebarSlot } from '../../src/app/workspace/sidebarSlot'
import { WorkspaceAgentPane } from '../../src/app/workspace/WorkspaceAgentPane'
import { Sidebar } from '../../src/components/sidebar/Sidebar'
import { setSidebarMode } from '../../src/components/sidebar/sidebarModeStore'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { receiveConversationReadStates } from '../../src/lib/agentUnreadSessions'
import { rememberOpenedConversation } from '../../src/lib/openedConversation'
import { queryClient } from '../../src/lib/query/client'
import { setBergaScreen } from '../../src/mexerica/berga/screen/preference'
import { rememberBergaSession } from '../../src/mexerica/berga/shell'
import { startClockPreference } from '../../src/mexerica/clock-format/preference'
import { WindowWithTopBar } from '../../src/mexerica/shell/TopBar'

import { SIDES } from './side-samples'

import type { WorkspaceController } from '../../src/app/workspace/useWorkspaceController'
import type { UserInfo } from '../../src/types'

const params = new URLSearchParams(location.search)
const side = SIDES[params.get('scene') === 'forty' ? 'forty' : 'three']
const noop = () => {}

startClockPreference(localStorage.getItem('nuphos.locale') ?? 'pt-BR')
setStorageAccount('me@preview')
setBergaScreen('team', 'me', params.get('screen') !== 'off')
rememberBergaSession('team', 'me', 'berga')
setSidebarMode('team', 0)
receiveConversationReadStates(side.conversations)
rememberOpenedConversation({
  sessionId: 'berga',
  berga: true,
  messages: [],
} as unknown as Parameters<typeof rememberOpenedConversation>[0])

const user = { id: 'me', name: 'Ana', email: 'ana@example.com' } as UserInfo
const ws = new Proxy(
  { selectedSessionId: 'berga', workspaceActions: { toggleDock: noop }, mainPageOpen: false },
  { get: (known, key) => (key in known ? known[key as keyof typeof known] : undefined) },
) as unknown as WorkspaceController
const topBar = createSidebarSlot()

export function Window() {
  const [collapsed, setCollapsed] = useState(params.has('collapsed'))
  const [active, setActive] = useState('team.agent')

  return (
    <WindowWithTopBar topBar={topBar} className="flex">
      <Sidebar
        scope={{ kind: 'team', teamId: 'team' }}
        active={active}
        agentSessionId="berga"
        user={user}
        onLogout={noop}
        onSearch={noop}
        onOpenPath={noop}
        onOpenUserSettings={noop}
        onBack={noop}
        onForward={noop}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((value) => !value)}
        onSelect={(key) => setActive(key.startsWith('agent-session:') ? 'team.agent' : key)}
        teamSegment={{ label: 'Meu espaço de trabalho', options: [] }}
      />
      <div className="flex min-w-0 flex-1">
        <div
          data-workspace-split-pane="preview"
          className="relative flex min-w-0 flex-1 overflow-hidden"
        >
          <WorkspaceAgentPane ws={ws} teamId="team" user={user} />
          <button type="button" className="workspace-dock-toggle" aria-pressed="false">
            ▢
          </button>
        </div>
      </div>
    </WindowWithTopBar>
  )
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <QueryClientProvider client={queryClient}>
      <CurrentUserContext.Provider value={user}>
        <div className="sidebar-surface" style={{ height: '100vh' }}>
          <Window />
        </div>
      </CurrentUserContext.Provider>
    </QueryClientProvider>
  </ThemeProvider>,
)

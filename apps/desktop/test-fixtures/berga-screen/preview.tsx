import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { queryClient } from '../../src/lib/query/client'
import { TowerColumn } from '../../src/mexerica/berga/screen/TowerColumn'
import { startClockPreference } from '../../src/mexerica/clock-format/preference'

import type { UserInfo } from '../../src/types'

startClockPreference(localStorage.getItem('nuphos.locale') ?? 'pt-BR')

const user = { id: 'me', name: 'Ana' } as UserInfo

// Blank stand-ins for the sidebar and the chat, sized as on a 1504 px window. Inline styles:
// Tailwind does not read this folder.
createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <QueryClientProvider client={queryClient}>
      <CurrentUserContext.Provider value={user}>
        <div className="flex bg-surface" style={{ height: '100vh', padding: '52px 8px 8px 324px' }}>
          <div
            className="flex min-w-0 flex-1 overflow-hidden bg-surface-sheet"
            style={{ borderRadius: 12 }}
          >
            <div className="min-w-0 flex-1" />
            <TowerColumn
              teamId="team"
              userId="me"
              summaryOpen={false}
              onOpenConversation={() => {}}
            />
          </div>
        </div>
      </CurrentUserContext.Provider>
    </QueryClientProvider>
  </ThemeProvider>,
)

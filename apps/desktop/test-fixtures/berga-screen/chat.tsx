import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import { ChatColumn } from '../../src/components/agent/panel/ChatColumn'
import { Composer } from '../../src/components/agent/panel/Composer'
import { Conversation } from '../../src/components/agent/panel/Conversation'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { t } from '../../src/i18n'
import { queryClient } from '../../src/lib/query/client'
import { setTowerColumn } from '../../src/mexerica/berga/screen/column'
import { BergaScreenContext } from '../../src/mexerica/berga/screen/context'
import { TowerColumn } from '../../src/mexerica/berga/screen/TowerColumn'
import { useScrollbarInset } from '../../src/mexerica/berga/screen/useScrollbarInset'
import { useWaitingLine } from '../../src/mexerica/berga/screen/useWaitingLine'
import { startClockPreference } from '../../src/mexerica/clock-format/preference'

import { transcript } from './samples'

import type { Tab } from '../../src/components/agent/panel/model'
import type { UserInfo } from '../../src/types'

startClockPreference(localStorage.getItem('nuphos.locale') ?? 'pt-BR')

const name = new URLSearchParams(location.search).get('scene') ?? 'chat'
const user = { id: 'me', name: 'Ana' } as UserInfo
const tab = {
  id: 'tab',
  sessionId: 'berga',
  title: 'Berga',
  berga: true,
  messages: transcript(name),
  streaming: false,
  connected: true,
} as unknown as Tab

if (name === 'collapsed') setTowerColumn({ open: false })

export function Chat() {
  const [composer, setComposer] = useState<HTMLDivElement | null>(null)
  const waitingLine = useWaitingLine('team', 'me', true, () => {})

  useScrollbarInset(composer, tab.sessionId, true)

  return (
    <div className="relative grid min-h-0 min-w-0 flex-1 grid-cols-1 grid-rows-[1fr_auto]">
      <div className="col-start-1 row-start-1 flex min-h-0 flex-col overflow-hidden">
        <Conversation tab={tab} teamId="team" composer={composer} onOpenNuphosLink={() => true} />
      </div>
      <div ref={setComposer} className="col-start-1 row-start-2 z-10">
        <ChatColumn>
          <Composer
            placeholder={t('Ask Berga')}
            aboveStatus={waitingLine}
            onSend={() => true}
            onStop={() => {}}
          />
        </ChatColumn>
      </div>
    </div>
  )
}

// A blank stand-in for the sidebar, sized as on a 1504 px window. Inline styles: Tailwind does
// not read this folder.
createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <QueryClientProvider client={queryClient}>
      <CurrentUserContext.Provider value={user}>
        <div className="flex bg-surface" style={{ height: '100vh', padding: '52px 8px 8px 324px' }}>
          <div
            className="flex min-w-0 flex-1 overflow-hidden bg-surface-sheet"
            style={{ borderRadius: 12 }}
          >
            <BergaScreenContext.Provider value>
              <Chat />
            </BergaScreenContext.Provider>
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

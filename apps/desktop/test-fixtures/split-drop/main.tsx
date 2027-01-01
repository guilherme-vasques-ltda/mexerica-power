import { useEffect, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/nunito'
import '../../src/index.css'
import { PaneGrip } from '../../src/app/workspace/PaneGrip'
import { createWorkspaceState, teamScopeOf } from '../../src/app/workspace/store/workspaceState'
import { createWorkspaceStore } from '../../src/app/workspace/store/workspaceStore'
import { useWorkspacePane } from '../../src/app/workspace/WorkspacePaneContext'
import { WorkspaceSplits } from '../../src/app/workspace/WorkspaceSplits'
import { SessionRowSurface } from '../../src/components/sidebar/SessionRowSurface'
import { queryClient } from '../../src/lib/query/client'
import { queryKeys } from '../../src/lib/query/keys'

import type { WorkspaceStore } from '../../src/app/workspace/store/workspaceStore'
import type { UserInfo } from '../../src/types'

Object.assign(window, {
  api: new Proxy(
    { apiUrlSync: () => 'https://api.example.com' },
    {
      get: (own, name) =>
        Reflect.get(own, name) ??
        (String(name).startsWith('on') ? () => () => {} : () => Promise.resolve(null)),
    },
  ),
})

const chats = [
  { sessionId: 'proposal', title: 'Proposta' },
  { sessionId: 'costs', title: 'Custos' },
  { sessionId: 'long', title: 'Planejamento trimestral do pomar do norte e das cooperativas' },
]
const titleOf = (id: string | null) => chats.find((chat) => chat.sessionId === id)?.title ?? '—'

queryClient.setQueryData(queryKeys.agentSessions('t1'), chats)

const panes = new Map<string, WorkspaceStore>()

Object.assign(window, { panes })

export function Pane() {
  const pane = useWorkspacePane()
  const register = pane?.registerStore
  const [store] = useState(() =>
    createWorkspaceStore({
      ...createWorkspaceState(),
      sessionId: 'proposal',
      ...pane?.initialState,
      teamsKnown: true,
      teamScope: teamScopeOf('t1'),
    }),
  )
  const sessionId = useSyncExternalStore(store.subscribe, () => store.getState().sessionId)
  const id = pane?.paneId ?? 'primary'

  useEffect(() => {
    panes.set(id, store)

    return register?.(store)
  }, [id, register, store])

  return (
    <div className="h-full border border-line-control bg-main text-main">
      <PaneGrip label={titleOf(sessionId)} />
      <h2 data-title className="truncate px-4 pt-4 text-[14px] font-medium">
        {titleOf(sessionId)}
      </h2>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <div className="bg-surface-base text-main" style={{ display: 'flex', height: '100vh' }}>
    <nav style={{ width: 200, flexShrink: 0, padding: 8 }}>
      {chats.map((chat) => (
        <SessionRowSurface
          key={chat.sessionId}
          item={{ key: `agent-session:${chat.sessionId}`, label: chat.title, enabled: true }}
          active={false}
          onSelect={() => {}}
          sessionId={chat.sessionId}
          teamId="t1"
        >
          <span data-row={chat.sessionId} className="block truncate px-2 py-2 text-[13px]">
            {chat.title}
          </span>
        </SessionRowSurface>
      ))}
    </nav>
    <div style={{ display: 'flex', minWidth: 0, flex: 1 }}>
      <WorkspaceSplits
        user={{ id: 'u1', name: 'Mei', email: 'mei@example.com' } as UserInfo}
        onUserUpdated={() => {}}
        onLogout={() => Promise.resolve()}
        Pane={Pane}
      />
    </div>
  </div>,
)

import { useState } from 'react'

import { EditableConversationTitle } from '../../src/components/agent/panel/ConversationTitleEditor'
import { BotDetailsCard } from '../../src/components/channels/BotDetailsCard'
import { useAgentSessions } from '../../src/components/sidebar/agentSessions'
import { Button } from '../../src/components/ui/button'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { useSettingsRequests } from '../../src/mexerica/settings-link/openSettings'
import { SettingsPage } from '../../src/views/SettingsPage'

import type { AtlasTeam, UserInfo } from '../../src/types'

const team: AtlasTeam = { id: 't1', name: 'Padaria Sol', role: 'EDITOR' }
const user: UserInfo = { id: 'u1', name: 'Ana Souza', email: '', username: 'ana' }
const noop = () => {}

/** A chat's heading and Bot card, the two ways into the editor, under the real Settings page. */
export function Chat({ first, open }: { first: string; open: string | null }) {
  const [bot, setBot] = useState(first)
  const [settings, setSettings] = useState(open === null ? null : { section: open, n: 0 })
  const rows = useAgentSessions(team.id).data ?? []
  const shown = rows.find((row) => row.sessionId === bot)

  useSettingsRequests(
    (section) => setSettings((last) => ({ section, n: (last?.n ?? 0) + 1 })),
    true,
  )

  return (
    <CurrentUserContext.Provider value={user}>
      <div className="flex min-h-screen flex-col bg-main text-main">
        <header className="flex h-11 items-center gap-3 border-b border-line-control px-4 text-[13px]">
          <EditableConversationTitle
            sessionId={bot}
            teamId={team.id}
            title={shown?.title ?? ''}
            canRename={shown?.isOwner === true}
          />
          <span className="ms-auto flex gap-1">
            {rows.map((row) => (
              <Button
                key={row.sessionId}
                size="sm"
                variant={row.sessionId === bot ? 'secondary' : 'ghost'}
                onClick={() => setBot(row.sessionId)}
              >
                {row.title}
              </Button>
            ))}
          </span>
        </header>
        <aside className="ms-auto w-[304px] p-3" data-chat={bot}>
          <BotDetailsCard
            teamId={team.id}
            bot={bot}
            title={shown?.title ?? ''}
            agent={{ avatar: shown?.avatar, provider: shown?.agentRuntime }}
            owned={shown?.isOwner === true}
            canOpenDesktop={false}
          />
        </aside>
      </div>
      {settings && (
        <SettingsPage
          key={settings.n}
          initialSection={settings.section}
          user={user}
          team={team}
          onClose={() => setSettings(null)}
          onUserUpdated={noop}
          onTeamUpdated={noop}
          onTeamRemoved={noop}
          onSignOut={noop}
          onOpenConversation={(id) => {
            setSettings(null)
            setBot(id)
          }}
        />
      )}
    </CurrentUserContext.Provider>
  )
}

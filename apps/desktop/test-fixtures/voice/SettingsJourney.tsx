import { useState } from 'react'

import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { useSettingsRequests } from '../../src/mexerica/settings-link/openSettings'
import { SettingsPage } from '../../src/views/SettingsPage'

import type { AtlasTeam, UserInfo } from '../../src/types'

const team: AtlasTeam = { id: 't1', name: 'Equipe de exemplo', role: 'EDITOR' }
const noop = () => undefined

export function SettingsJourney({ entryPoint }: { entryPoint: string }) {
  const [entry, setEntry] = useState({
    // A section's own key (such as page.ai) opens on it.
    section: entryPoint.includes('.')
      ? entryPoint
      : entryPoint === 'bots'
        ? 'bots.list'
        : 'account.voice',
    n: 0,
  })
  const [active, setActive] = useState(true)
  const [id, setId] = useState('u1')

  useSettingsRequests((section) => setEntry(({ n }) => ({ section, n: n + 1 })), active)
  Object.assign(window, {
    switchFixtureVoiceUser: () => setId((old) => (old === 'u1' ? 'u2' : 'u1')),
  })

  if (!active) return <p>Aplicativo</p>
  const user: UserInfo = { id, name: 'Pessoa de exemplo', email: '', username: 'exemplo' }

  return (
    <CurrentUserContext.Provider value={user}>
      <ThemeProvider>
        <SettingsPage
          key={entry.n}
          initialSection={entry.section}
          user={user}
          team={team}
          onClose={() => setActive(false)}
          onUserUpdated={noop}
          onTeamUpdated={noop}
          onTeamRemoved={noop}
          onSignOut={noop}
        />
      </ThemeProvider>
    </CurrentUserContext.Provider>
  )
}

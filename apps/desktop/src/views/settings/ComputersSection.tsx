import { useState } from 'react'

import { PageAsideContext } from '../../hooks/usePageAside'
import { t } from '../../i18n'

import { AgentSection } from './AgentSection'
import { NoTeam, SettingsPageFrame } from './TeamPageSections'

import type { AtlasTeam } from '../../types'

/** Reuses the complete computer/runtime page, including its details and Add action. */
export function ComputersSection({
  team,
  openDeviceId,
  onOpenConversation,
}: {
  team: AtlasTeam | undefined
  openDeviceId?: string | null
  onOpenConversation?: (sessionId: string) => void
}) {
  const [filter, setFilter] = useState('')
  const [aside, setAside] = useState<HTMLDivElement | null>(null)

  if (!team) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('Computers & runtimes')}
      filter={filter}
      onFilterChange={setFilter}
      // The search filters the runtimes listed below the computers; a count beside it read as
      // the computers.
      searchLabel={t('Search runtimes')}
      // The collapsed box fits a word, not the label.
      searchPlaceholder={t('Runtimes|search')}
    >
      <PageAsideContext.Provider value={aside}>
        <div className="flex min-h-0 flex-1 @container">
          <AgentSection
            teamId={team.id}
            isAdmin={team.role === 'ADMINISTRATOR'}
            filter={filter}
            openDeviceId={openDeviceId}
            onOpenConversation={onOpenConversation}
          />
          <div ref={setAside} className="flex min-h-0 shrink-0" />
        </div>
      </PageAsideContext.Provider>
    </SettingsPageFrame>
  )
}

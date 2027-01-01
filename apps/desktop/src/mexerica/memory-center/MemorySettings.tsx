// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import clsx from 'clsx'
import { UserRound, UsersRound } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { AgentMemoriesView } from '../../views/AgentMemoriesView'
import { useSavedAnswersOffered } from '../saved-answers/queries'
import { InstructionsSection } from '../../views/settings/InstructionsSection'
import { NoTeam, SettingsPageFrame } from '../../views/settings/TeamPageSections'
import { useResetOnKey } from '../../views/useResetOnKey'

import { memoryTabLabel } from './settings-route'

import type { AtlasTeam } from '../../types'
import type { MemorySettingsTab } from './settings-route'
import type { ReactNode } from 'react'

const personal = ['personal', 'personal-instructions', 'preferences'] as const
const shared = ['team', 'team-instructions'] as const
const within = (tabs: readonly MemorySettingsTab[], tab: MemorySettingsTab) => tabs.includes(tab)

function MemoryNavigation({
  tab,
  saved,
  onSelect,
}: {
  tab: MemorySettingsTab
  /** The server keeps answers: an older one has no such tab. */
  saved: boolean
  onSelect: (tab: MemorySettingsTab) => void
}) {
  let scope: 'personal' | 'team' | undefined

  if (within(personal, tab)) scope = 'personal'
  else if (within(shared, tab)) scope = 'team'

  const destinations =
    tab === 'personal-instructions' || tab === 'team-instructions'
      ? ([
          'personal-instructions',
          'team-instructions',
          ...(scope === 'personal' ? (['personal', 'preferences'] as const) : (['team'] as const)),
        ] as const)
      : scope === 'personal'
        ? personal
        : shared
  const renderRoute = (id: MemorySettingsTab, current: boolean, label = memoryTabLabel(id)) => (
    <Button
      key={id}
      type="button"
      variant="ghost"
      size="sm"
      aria-current={current ? 'page' : undefined}
      className={clsx(
        current && 'bg-surface-sunken font-semibold text-main underline underline-offset-4',
      )}
      onClick={() => onSelect(id)}
    >
      {id === 'personal' && <UserRound aria-hidden className="size-4 text-action-primary" />}
      {id === 'team' && <UsersRound aria-hidden className="size-4 text-status-success" />}
      {label}
    </Button>
  )

  return (
    <div className="shrink-0 border-b border-line-control/60 px-6 py-2">
      <nav aria-label={t('Memories and instructions')} className="flex flex-wrap gap-1">
        {renderRoute('personal', scope === 'personal', t('Personal'))}
        {renderRoute('team', scope === 'team', t('Team'))}
        {(['notebooks', 'reviews', 'methods', 'projects'] as const).map((id) =>
          renderRoute(id, id === tab),
        )}
        {saved && renderRoute('saved-answers', tab === 'saved-answers')}
      </nav>
      {scope && (
        <nav
          aria-label={
            tab.endsWith('-instructions')
              ? t('Instructions')
              : scope === 'personal'
                ? t('Personal')
                : t('Team')
          }
          className="mt-1 flex flex-wrap gap-1 border-t border-line-control/60 pt-1"
        >
          {destinations.map((id) => renderRoute(id, id === tab))}
        </nav>
      )}
      {tab === 'personal-instructions' && (
        <p className="mt-1 max-w-prose text-[12.5px] text-secondary">
          {t(
            'Use your profile for facts about you and personal instructions for how Bots should help you in this team.',
          )}
        </p>
      )}
      {(tab === 'personal' || tab === 'team') && (
        <p className="mt-1 max-w-prose text-[12.5px] text-secondary">
          {tab === 'personal'
            ? t(
                'Facts and preferences the Bots use for you in this team. Only you can see and manage them here.',
              )
            : t('Shared memories are visible to the team. Changes depend on your permissions.')}
        </p>
      )}
    </div>
  )
}

export function MemorySettings({
  team,
  tab: asked,
  onSelect,
  initialFilter = '',
  onOpenAgentChat,
}: {
  team: AtlasTeam | undefined
  tab: MemorySettingsTab
  onSelect: (tab: MemorySettingsTab) => void
  initialFilter?: string
  onOpenAgentChat?: (prompt: string, options?: { send?: boolean }) => void
}) {
  const userId = useCurrentUser()?.id
  const [filter, setFilter] = useState(initialFilter)
  const [count, setCount] = useState<number>()
  const saved = useSavedAnswersOffered(team?.id).data
  const tab = asked === 'saved-answers' && saved === false ? 'personal' : asked

  useResetOnKey(tab, () => setCount(undefined))

  const searchable =
    tab === 'personal' || tab === 'team' || tab === 'notebooks' || tab === 'reviews'
  let content: ReactNode

  if (!team) {
    content = <NoTeam />
  } else if (tab === 'team-instructions' || tab === 'personal-instructions') {
    content = (
      <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        <div className="mx-auto max-w-[640px] px-6 py-5">
          <InstructionsSection
            key={JSON.stringify([team.id, userId, tab])}
            team={team}
            scope={tab === 'team-instructions' ? 'team' : 'personal'}
          />
        </div>
      </div>
    )
  } else {
    content = (
      <AgentMemoriesView
        tab={tab}
        teamId={team.id}
        filter={filter}
        onCount={setCount}
        onOpenAgentChat={onOpenAgentChat}
      />
    )
  }

  return (
    <SettingsPageFrame
      title={t('Memories and instructions')}
      subtitle={t('Memories are what Bots remember. Instructions are rules they should follow.')}
      searchable={Boolean(team && searchable)}
      filter={filter}
      onFilterChange={setFilter}
      count={searchable ? count : undefined}
      navigation={team && <MemoryNavigation tab={tab} saved={saved === true} onSelect={onSelect} />}
    >
      {content}
    </SettingsPageFrame>
  )
}

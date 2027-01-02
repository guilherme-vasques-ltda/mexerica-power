// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { ArrowLeft } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Button } from '../components/ui/button'
import { HeaderEdge } from '../components/ui/header-edge'
import { t } from '../i18n'
import { isImeEscape } from '../lib/imeEscape'
import { ManagementSection } from '../mexerica/admin/ManagementSection'
import { MANAGEMENT_SECTION } from '../mexerica/admin/settings-nav'
import { TeamWiki } from '../mexerica/drive/TeamWiki'
import { MemorySettings } from '../mexerica/memory-center/MemorySettings'
import { MEMORY_SETTINGS_SECTION, memoryTabTarget } from '../mexerica/memory-center/settings-route'
import {
  BOTS_SECTION,
  CONNECTORS_SECTION,
  KEYS_SECTION,
  WIKI_SECTION,
  resolveSection,
} from '../mexerica/settings/catalog'
import { HELP_SECTION } from '../mexerica/settings/section-keys'
import { CHAT_SETTINGS_ENTRY } from '../mexerica/settings/chat-settings-entry'
import { pageOf, settingsPageList } from '../mexerica/settings/pages'
import { MexericaSettingsSection } from '../mexerica/settings/sections'
import { completeSettings, OptionsShown } from '../mexerica/settings/settings-mode'
import { SettingsHub } from '../mexerica/settings/SettingsHub'
import { leaveSettings } from '../mexerica/settings-link/leaveGuard'
import { useSettingsGroups } from '../mexerica/settings/use-settings-groups'
import { currentVoiceToTextAccount } from '../mexerica/voice/voice-to-text'

import { ArchivedChatsSection } from './settings/ArchivedChatsSection'
import { BillingSection } from './settings/BillingSection'
import { ComputersSection } from './settings/ComputersSection'
import { AuditSection, MembersSection } from './settings/personalSections'
import { TEAM_SETTINGS_DEFAULT_SECTION } from './settings/settingsNav'
import { SettingsNav } from './settings/SettingsNavPanel'
import { SettingsSectionBody } from './settings/SettingsSectionBody'
import { NoTeam, SkillsSection } from './settings/TeamPageSections'

import type { JournalChatTarget } from '../lib/journalEvent'
import type { AtlasTeam, UserInfo } from '../types'
import type { ReactNode } from 'react'

type Props = {
  onClose: () => void
  team: AtlasTeam | undefined
  user: UserInfo
  onUserUpdated: (user: UserInfo) => void
  onTeamUpdated: (team: AtlasTeam) => void
  /** The team was deleted (owner) or left (member); the caller drops scope off it. */
  onTeamRemoved: (teamId: string) => void
  onSignOut: () => void
  onOpenConversation?: (sessionId: string, teamId?: string) => void
  /** Open a fresh agent chat with a prompt (closes Settings first). */
  onOpenAgentChat?: (prompt: string, options?: { send?: boolean }) => void
  /** Open an audit conversation in the read-only viewer (closes Settings first). */
  onOpenAuditConversation?: (sessionId: string, locate?: JournalChatTarget) => void
  /** Section to land on; its prefix also picks User settings vs Team settings. */
  initialSection?: string
  /** Search the landing section starts with (a skill deep link names its skill). */
  initialFilter?: string
  /** Open Connectors and Mexerica Plugins (closes Settings first). */
  onOpenConnectors?: () => void
  /** Open the keyboard shortcuts (closes Settings first). */
  onOpenShortcutsHelp?: () => void
}

/** Settings remounts on open so its active section resets to the default. */
export function SettingsPage({
  onClose,
  team,
  user,
  onTeamUpdated,
  onTeamRemoved,
  onSignOut,
  onUserUpdated,
  onOpenConversation,
  onOpenAgentChat,
  onOpenAuditConversation,
  initialSection,
  initialFilter,
  onOpenConnectors,
  onOpenShortcutsHelp,
}: Props) {
  const [landing, setLanding] = useState(() =>
    resolveSection(initialSection ?? TEAM_SETTINGS_DEFAULT_SECTION),
  )
  const [visit, setVisit] = useState(0)
  const [openDeviceId, setOpenDeviceId] = useState<string | null>(null)
  const section = landing.section
  const scroller = useRef<HTMLDivElement>(null)
  const scope = JSON.stringify([user.id, currentVoiceToTextAccount(user.id), team?.id])
  const [voiceOrigin, setVoiceOrigin] = useState<{ scope: string; top: number }>()
  const origin = voiceOrigin?.scope === scope ? voiceOrigin : undefined

  if (voiceOrigin && !origin) setVoiceOrigin(undefined)
  // Something the person looked for opens with every option in view.
  const [found, setFound] = useState(false)
  const setSection = (key: string, wasFound = false, deviceId?: string) => {
    setOpenDeviceId(key === 'workspace.computers' ? (deviceId ?? null) : null)
    setVoiceOrigin(undefined)
    setVisit((last) => last + 1)
    setLanding(resolveSection(key))
    setFound(wasFound)
  }
  const openBotsFromVoice = () => {
    setVoiceOrigin({ scope, top: scroller.current?.scrollTop ?? 0 })
    setLanding(resolveSection(BOTS_SECTION))
  }
  const restoreVoiceCard = (card: HTMLButtonElement | null) => {
    if (!card || !origin) return
    if (scroller.current) scroller.current.scrollTop = origin.top
    card.focus({ preventScroll: true })
    setVoiceOrigin(undefined)
  }
  const focusVoiceBack = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return
    if (scroller.current) scroller.current.scrollTop = 0
    button.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented) return
      if (e.key === 'Escape' && !isImeEscape(e)) leaveSettings(onClose)
    }
    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const openAuditConversation = onOpenAuditConversation
    ? (sessionId: string, locate?: JournalChatTarget) => {
        onClose()
        onOpenAuditConversation(sessionId, locate)
      }
    : undefined
  const pageProps = { teamId: team?.id, currentUserId: user.id, onOpenAgentChat }
  const fullHeightSections: Partial<Record<string, ReactNode>> = {
    'workspace.computers': <ComputersSection {...{ team, openDeviceId, onOpenConversation }} />,
    'workspace.members': <MembersSection teamId={team?.id} currentUserId={user.id} />,
    'workspace.billing': team ? (
      <BillingSection
        teamId={team.id}
        isAdmin={team.role === 'ADMINISTRATOR'}
        onOpenByok={() => setSection(KEYS_SECTION, true)}
        onOpenComputer={(deviceId) => setSection('workspace.computers', false, deviceId)}
        onOpenSupport={() => setSection(HELP_SECTION, true)}
      />
    ) : (
      <NoTeam />
    ),
    'workspace.skills': (
      <SkillsSection key={initialFilter} {...pageProps} initialFilter={initialFilter} />
    ),
    [WIKI_SECTION]: team ? (
      <TeamWiki
        key={JSON.stringify([user.id, team.id, visit])}
        team={team}
        userId={user.id}
        onSelect={setSection}
        onOpenConversation={(id) => onOpenConversation?.(id)}
      />
    ) : (
      <NoTeam />
    ),
    [MEMORY_SETTINGS_SECTION]: (
      <MemorySettings
        key={JSON.stringify([user.id, team?.id])}
        team={team}
        tab={landing.memoryTab ?? 'personal'}
        onSelect={(tab) => setSection(memoryTabTarget(tab))}
        initialFilter={resolveSection(initialSection ?? '').memoryTab ? initialFilter : undefined}
        onOpenAgentChat={onOpenAgentChat}
      />
    ),
    'workspace.audit': (
      <AuditSection teamId={team?.id} onOpenConversation={openAuditConversation} />
    ),
    [MANAGEMENT_SECTION]: <ManagementSection />,
    'workspace.archived': (
      <ArchivedChatsSection
        teamId={team?.id}
        userId={user.id}
        onOpenConversation={(sessionId) => onOpenConversation?.(sessionId)}
      />
    ),
  }
  const fullHeightSection = fullHeightSections[section]
  const navGroups = useSettingsGroups(user.id, team?.id)
  const page = pageOf(section)
  const listing = page?.key === section
  const complete = completeSettings.use()
  const sections = navGroups.find((group) => group.page === page?.key)?.items ?? []
  const select = (key: string, wasFound = false) =>
    leaveSettings(() =>
      key === CONNECTORS_SECTION && onOpenConnectors
        ? onOpenConnectors()
        : setSection(key, wasFound),
    )

  return (
    <div className="fixed inset-0 z-50 flex flex-col content-canvas text-main">
      {/* Match the titlebar row the operation pages sit under, so the settings
          content starts at the same vertical offset. */}
      <div className="titlebar-drag desk-titlebar-row flex-shrink-0" />

      <div className="flex min-h-0 flex-1">
        <SettingsNav
          key={landing.anchor === CHAT_SETTINGS_ENTRY ? CHAT_SETTINGS_ENTRY : undefined}
          pages={settingsPageList(navGroups, { full: complete, section, teamName: team?.name })}
          groups={navGroups}
          section={page?.key ?? section}
          onSelect={select}
          onBack={() => leaveSettings(onClose)}
        />

        <main className="flex flex-1 min-h-0 min-w-0 flex-col">
          {/* The settings page is one sheet, starting under the title-bar row. */}
          <div className="workspace-content-surface !mt-0 flex flex-1 min-h-0 flex-col overflow-hidden">
            {page && !listing && !page.searchOnly && !origin && (
              <div className="px-4 pt-3">
                <Button size="sm" variant="ghost" onClick={() => select(page.key)}>
                  <ArrowLeft aria-hidden className="size-4" />
                  {page.title}
                </Button>
              </div>
            )}
            <OptionsShown value={found || Boolean(landing.anchor)}>
              {fullHeightSection ?? (
                <HeaderEdge ref={scroller} className="flex-1 overflow-y-auto scrollbar-thin">
                  <div
                    className={
                      section === 'account.voice' || section === 'device.skyberga'
                        ? 'mx-auto max-w-[1080px] px-4 py-6 md:px-8'
                        : 'max-w-[640px] mx-auto py-10 px-8'
                    }
                  >
                    {team && section === BOTS_SECTION && origin && (
                      <Button
                        ref={focusVoiceBack}
                        size="sm"
                        variant="ghost"
                        className="mb-3"
                        onClick={() =>
                          leaveSettings(() => setLanding(resolveSection('account.voice')))
                        }
                      >
                        <ArrowLeft aria-hidden className="size-4" />
                        {t('Back to Voice')}
                      </Button>
                    )}
                    <SettingsHub
                      page={listing ? page : undefined}
                      items={sections}
                      onSelect={select}
                    >
                      <MexericaSettingsSection
                        section={section}
                        anchor={landing.anchor}
                        botEditor={landing.botEditor}
                        visit={visit}
                        onClose={onClose}
                        teamId={team?.id}
                        userId={user.id}
                        onSelect={setSection}
                        onOpenConversation={onOpenConversation}
                        onOpenShortcutsHelp={onOpenShortcutsHelp}
                        fallback={
                          <SettingsSectionBody
                            key={section === 'account.voice' ? scope : undefined}
                            section={section}
                            anchor={landing.anchor}
                            onSelect={setSection}
                            team={team}
                            user={user}
                            onUserUpdated={onUserUpdated}
                            onTeamUpdated={onTeamUpdated}
                            onTeamRemoved={onTeamRemoved}
                            onSignOut={onSignOut}
                            onOpenConversation={onOpenConversation}
                            onOpenBotsFromVoice={team ? openBotsFromVoice : undefined}
                            voiceCardRef={
                              section === 'account.voice' && origin ? restoreVoiceCard : undefined
                            }
                          />
                        }
                      />
                    </SettingsHub>
                  </div>
                </HeaderEdge>
              )}
            </OptionsShown>
          </div>
        </main>
      </div>
    </div>
  )
}

import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { useHelpMenu } from '../../components/sidebar/useHelpMenu'
import { Button } from '../../components/ui/button'
import { Kbd } from '../../components/ui/kbd'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { CHANGELOG_INDEX_URL } from '../../lib/whatsNew'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'
import { UpdatesSection } from '../../views/settings/UpdatesSection'
import { AlonePanel } from '../act-alone/AlonePanel'
import { AiForBotsSection } from '../ai-for-bots/AiForBotsSection'
import { ActionApprovalSection } from '../approval-default/ActionApprovalSection'
import { ACTION_APPROVAL_SECTION } from '../approval-default/mode'
import { AutonomyPanel } from '../berga/AutonomyPanel'
import { towerQuery } from '../berga/queries'
import { mergePages } from '../berga/tower-model'
import { BotsSettings } from '../bot-settings/BotsSettings'
import { CONNECT_AI_SECTION } from '../connect-ai/settings-nav'
import { ConnectedAppsSection } from '../connected-apps/ConnectedAppsSection'
import { ContactDialog } from '../contact/ContactDialog'
import { FilesSettings } from '../files/FilesSettings'
import { STORAGE_CONNECT_ANCHOR } from '../files/settings-link'
import { MyPages } from '../pages/MyPages'
import { ProjectManagement } from '../projects/ProjectManagement'
import { SKYBERGA_SECTION } from '../skyberga/desktop-bridge.ts'
import { DesktopSettings } from '../skyberga/DesktopSettings'
import { SupportPage } from '../support-chat/SupportPage'
import { SupportRow } from '../support-chat/SupportRow'

import { AppearanceWithParts } from './AppearanceParts'
import {
  APPROVALS_SECTION,
  BOTS_SECTION,
  CONNECTED_APPS_SECTION,
  ENGINES_SECTION,
  FILES_SECTION,
  PAGES_SECTION,
  APPEARANCE_SECTION,
  HELP_SECTION,
  PROJECTS_SECTION,
} from './catalog'

import type { BotEditorRoute } from '../bot-settings/route'
import type { ComponentType, ReactNode } from 'react'

export type SectionContext = {
  anchor?: string
  /** The Bot editor asked for, when Settings opened on one. */
  botEditor?: BotEditorRoute
  /** Changes each time a page is picked, so picking Bot settings again returns to its list. */
  visit?: number
  onClose?: () => void
  teamId: string | undefined
  teamName?: string
  userId: string
  onSelect: (section: string) => void
  onOpenConversation?: (sessionId: string, teamId?: string) => void
  onOpenShortcutsHelp?: () => void
}

const ROW = 'flex items-center justify-between gap-3 py-3'

function ApprovalsSection({
  teamId,
  userId,
  onOpenConversation,
}: SectionContext & { teamId: string }) {
  const tower = useInfiniteQuery(towerQuery(teamId, userId), queryClient)
  const page = tower.data && mergePages(tower.data.pages)

  return (
    <div>
      <AlonePanel teamId={teamId} userId={userId} />
      {tower.isPending && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {tower.isError && (
        <LoadFailed
          message={t('Could not load automatic approvals.')}
          onRetry={() => void tower.refetch()}
        />
      )}
      {page?.autonomy && (
        <AutonomyPanel
          autonomy={page.autonomy}
          bots={page.bots}
          teamId={teamId}
          userId={userId}
          onOpenSession={(sessionId) => onOpenConversation?.(sessionId)}
        />
      )}
    </div>
  )
}

function FilesSection({ teamId, anchor }: { teamId: string; anchor?: string }) {
  return (
    <FilesSettings
      key={`${teamId}:${anchor ?? ''}`}
      teamId={teamId}
      startConnecting={anchor === STORAGE_CONNECT_ANCHOR}
    />
  )
}

function UpdatesWithEngines({ onSelect }: SectionContext) {
  return (
    <div>
      <UpdatesSection />
      <div className={`${ROW} mt-6 border-t border-line-control`}>
        <span className="text-[13px] text-secondary">
          {t('AI programs on this computer update in AI for Bots.')}
        </span>
        <Button size="sm" variant="secondary" onClick={() => onSelect(CONNECT_AI_SECTION)}>
          {t('Open')}
        </Button>
      </div>
    </div>
  )
}

function HelpSection({ onOpenShortcutsHelp, userId }: SectionContext) {
  const help = useHelpMenu(onOpenShortcutsHelp)
  const { changelog, update } = help
  const { markSeen, unread } = changelog
  const [contactOpen, setContactOpen] = useState(false)

  const [support, setSupport] = useState<'closed' | 'open' | 'left'>('closed')

  // Opening Help reads the news, as opening the old Help menu did.
  useEffect(() => {
    if (unread) markSeen()
  }, [unread, markSeen])

  if (support === 'open') return <SupportPage userId={userId} onBack={() => setSupport('left')} />

  return (
    <div>
      <SectionHeader
        title={t('Help')}
        description={t('Shortcuts, news and the full list of changes.')}
      />
      <div className="divide-y divide-line-control">
        {update?.percent === null && (
          <div className={ROW}>
            <span className="text-[13px] text-main">
              {t('Restart to update to {version}', { version: update.version })}
            </span>
            <Button size="sm" onClick={help.askToUpdate}>
              {t('Update')}
            </Button>
          </div>
        )}
        <SupportRow
          userId={userId}
          className={ROW}
          focused={support === 'left'}
          onOpen={() => setSupport('open')}
        />
        <div className={ROW}>
          <span className="text-[13px] text-main">{t('Talk to the people who make Mexerica')}</span>
          <Button size="sm" variant="secondary" onClick={() => setContactOpen(true)}>
            {t('Open')}
          </Button>
        </div>
        {onOpenShortcutsHelp && (
          <div className={ROW}>
            <span className="flex items-center gap-2 text-[13px] text-main">
              {t('Keyboard shortcuts')} <Kbd combo="mod+/" />
            </span>
            <Button size="sm" variant="secondary" onClick={onOpenShortcutsHelp}>
              {t('Open')}
            </Button>
          </div>
        )}
        {changelog.entries.slice(0, 3).map((entry) => (
          <div key={entry.slug} className={ROW}>
            <span className="min-w-0 truncate text-[13px] text-main">
              {t("What's new")} · {entry.title}
            </span>
            <Button size="sm" variant="secondary" onClick={() => changelog.openEntry(entry)}>
              {t('Open')}
            </Button>
          </div>
        ))}
        <div className={ROW}>
          <span className="text-[13px] text-main">{t('About Mexerica')}</span>
          <Button size="sm" variant="secondary" onClick={help.openAbout}>
            {t('Open')}
          </Button>
        </div>
        <div className={ROW}>
          <span className="text-[13px] text-main">{t('Full changelog')}</span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void api.appOpenExternal(CHANGELOG_INDEX_URL)}
          >
            {t('Open')}
          </Button>
        </div>
      </div>
      {help.dialogs}
      {contactOpen && <ContactDialog onClose={() => setContactOpen(false)} />}
    </div>
  )
}

const SCREENS_WITHOUT_CONTEXT: Partial<Record<string, ComponentType>> = {
  [SKYBERGA_SECTION]: DesktopSettings,
  [ACTION_APPROVAL_SECTION]: ActionApprovalSection,
}

/** The body of a section only Mexerica has, or of one it shows its own way; `fallback` for the rest. */
export function MexericaSettingsSection({
  section,
  fallback,
  ...context
}: SectionContext & { section: string; fallback: ReactNode }) {
  const { teamId } = context
  const Screen = SCREENS_WITHOUT_CONTEXT[section]

  if (Screen) return <Screen />
  if (section === PAGES_SECTION) return <MyPages onOpenConversation={context.onOpenConversation} />
  if (section === HELP_SECTION) return <HelpSection {...context} />
  // Engines was its own screen before AI for Bots; a link to it still lands there.
  if (section === CONNECT_AI_SECTION || section === ENGINES_SECTION)
    return <AiForBotsSection teamId={teamId} />
  if (section === CONNECTED_APPS_SECTION) return <ConnectedAppsSection userId={context.userId} />
  if (section === 'device.updates') return <UpdatesWithEngines {...context} />
  if (section === APPEARANCE_SECTION)
    return (
      <AppearanceWithParts
        teamId={teamId}
        teamName={context.teamName}
        userId={context.userId}
        anchor={context.anchor}
        appearance={fallback}
      />
    )
  if (teamId && section === APPROVALS_SECTION)
    return <ApprovalsSection {...context} teamId={teamId} />
  if (teamId && section === FILES_SECTION)
    return <FilesSection teamId={teamId} anchor={context.anchor} />
  if (teamId && section === PROJECTS_SECTION) return <ProjectManagement teamId={teamId} embedded />
  if (teamId && section === BOTS_SECTION)
    return (
      <BotsSettings
        key={context.visit}
        teamId={teamId}
        opened={context.botEditor}
        onLeave={context.onClose}
        onOpenConversation={context.onOpenConversation}
      />
    )

  return <>{fallback}</>
}

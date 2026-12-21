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
import { AiForBotsSection } from '../ai-for-bots/AiForBotsSection'
import { ActionApprovalSection } from '../approval-default/ActionApprovalSection'
import { ACTION_APPROVAL_SECTION } from '../approval-default/mode'
import { AutonomyPanel } from '../berga/AutonomyPanel'
import { towerQuery } from '../berga/queries'
import { mergePages } from '../berga/tower-model'
import { BotsSettings } from '../bot-settings/BotsSettings'
import { CONNECT_AI_SECTION } from '../connect-ai/settings-nav'
import { ConnectStoragePage } from '../files/ConnectStorage'
import { StoragePlace } from '../files/StoragePlace'
import { StorageUsageBar } from '../files/StorageUsageBar'
import { useStorageCapabilities, useStorageQuota } from '../files/use-bot-files'
import { ProjectManagement } from '../projects/ProjectManagement'
import { SKYBERGA_SECTION } from '../skyberga/desktop-bridge.ts'
import { DesktopSettings } from '../skyberga/DesktopSettings'

import { AppearanceWithParts } from './AppearanceParts'
import {
  STORAGE_CONNECT_ANCHOR,
  APPROVALS_SECTION,
  BOTS_SECTION,
  ENGINES_SECTION,
  FILES_SECTION,
  APPEARANCE_SECTION,
  HELP_SECTION,
  PROJECTS_SECTION,
} from './catalog'

import type { ComponentType, ReactNode } from 'react'

export type SectionContext = {
  anchor?: string
  teamId: string | undefined
  userId: string
  onSelect: (section: string) => void
  onOpenConversation?: (sessionId: string) => void
  onOpenShortcutsHelp?: () => void
}

const ROW = 'flex items-center justify-between gap-3 py-3'

function ApprovalsSection({
  teamId,
  userId,
  onOpenConversation,
}: SectionContext & { teamId: string }) {
  const tower = useInfiniteQuery(towerQuery(teamId, userId), queryClient)
  const autonomy = tower.data ? mergePages(tower.data.pages)?.autonomy : undefined

  return (
    <div>
      {tower.isPending && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {tower.isError && (
        <LoadFailed
          message={t('Could not load automatic approvals.')}
          onRetry={() => void tower.refetch()}
        />
      )}
      {autonomy && (
        <AutonomyPanel
          autonomy={autonomy}
          teamId={teamId}
          userId={userId}
          onOpenSession={(sessionId) => onOpenConversation?.(sessionId)}
        />
      )}
    </div>
  )
}

function FilesSection({ teamId, anchor }: { teamId: string; anchor?: string }) {
  const capabilities = useStorageCapabilities()
  const quota = useStorageQuota(capabilities.quota)
  const [connecting, setConnecting] = useState(anchor === STORAGE_CONNECT_ANCHOR)

  if (connecting && capabilities.move)
    return <ConnectStoragePage teamId={teamId} onBack={() => setConnecting(false)} />

  return (
    <div className="space-y-5">
      <SectionHeader
        title={t('Files and storage')}
        description={t('How much space your files take and where new ones go.')}
      />
      {typeof quota?.limitBytes === 'number' && <StorageUsageBar quota={quota} usage={undefined} />}
      {capabilities.move && <StoragePlace teamId={teamId} />}
      {capabilities.move && (
        <div className={`${ROW} border-t border-line-control`}>
          <span className="text-[13px] text-secondary">
            {t('Use a bucket of your own: Cloudflare R2, Amazon S3, Backblaze B2 or Bunny.')}
          </span>
          <Button size="sm" variant="secondary" onClick={() => setConnecting(true)}>
            {t('Connect my storage')}
          </Button>
        </div>
      )}
    </div>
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

function HelpSection({ onOpenShortcutsHelp }: SectionContext) {
  const help = useHelpMenu(onOpenShortcutsHelp)
  const { changelog, update } = help
  const { markSeen, unread } = changelog

  // Opening Help reads the news, as opening the old Help menu did.
  useEffect(() => {
    if (unread) markSeen()
  }, [unread, markSeen])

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
  if (section === HELP_SECTION) return <HelpSection {...context} />
  // Engines was its own screen before AI for Bots; a link to it still lands there.
  if (section === CONNECT_AI_SECTION || section === ENGINES_SECTION)
    return <AiForBotsSection teamId={teamId} />
  if (section === 'device.updates') return <UpdatesWithEngines {...context} />
  if (section === APPEARANCE_SECTION)
    return (
      <AppearanceWithParts
        teamId={teamId}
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
    return <BotsSettings teamId={teamId} onOpenConversation={context.onOpenConversation} />

  return <>{fallback}</>
}

import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { api } from '../../api'
import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { useHelpMenu } from '../../components/sidebar/useHelpMenu'
import { Button } from '../../components/ui/button'
import { Kbd } from '../../components/ui/kbd'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'
import { CHANGELOG_INDEX_URL } from '../../lib/whatsNew'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'
import { UpdatesSection } from '../../views/settings/UpdatesSection'
import { AutonomyPanel } from '../berga/AutonomyPanel'
import { BriefSettings } from '../berga/BriefSettings'
import { towerQuery } from '../berga/queries'
import { mergePages } from '../berga/tower-model'
import { useBrief } from '../berga/useBrief'
import { EngineUpdatesCard } from '../engine-updates/EngineUpdatesCard'
import { useEngineUpdates } from '../engine-updates/use-engine-updates'
import { StoragePlace } from '../files/StoragePlace'
import { StorageUsageBar } from '../files/StorageUsageBar'
import { useStorageCapabilities, useStorageQuota } from '../files/use-bot-files'
import { SKYBERGA_SECTION } from '../skyberga/desktop-bridge.ts'
import { DesktopSettings } from '../skyberga/DesktopSettings'

import {
  APPROVALS_SECTION,
  BOTS_SECTION,
  ENGINES_SECTION,
  FILES_SECTION,
  HELP_SECTION,
  NOTICES_SECTION,
} from './catalog'

import type { ReactNode } from 'react'

export type SectionContext = {
  teamId: string | undefined
  userId: string
  onSelect: (section: string) => void
  onOpenConversation?: (sessionId: string) => void
  onOpenShortcutsHelp?: () => void
}

const ROW = 'flex items-center justify-between gap-3 py-3'

function NoticesSection({ teamId, userId }: { teamId: string; userId: string }) {
  const { brief, write } = useBrief({ teamId, userId }, true)

  return (
    <div>
      <SectionHeader
        title={t('Notices and focus')}
        description={t('When Berga tells you something, and when it waits.')}
      />
      {brief.isPending && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {brief.isError && (
        <LoadFailed
          message={t('Could not load your notices.')}
          onRetry={() => void brief.refetch()}
        />
      )}
      {brief.data && (
        <BriefSettings
          brief={brief.data}
          pending={write.isPending}
          onChange={(prefs) => write.mutate({ kind: 'prefs', prefs })}
        />
      )}
    </div>
  )
}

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

function FilesSection({ teamId }: { teamId: string }) {
  const capabilities = useStorageCapabilities()
  const quota = useStorageQuota(capabilities.quota)

  return (
    <div className="space-y-5">
      <SectionHeader
        title={t('Files and storage')}
        description={t('How much space your files take and where new ones go.')}
      />
      {typeof quota?.limitBytes === 'number' && <StorageUsageBar quota={quota} usage={undefined} />}
      {capabilities.move && <StoragePlace teamId={teamId} />}
    </div>
  )
}

function BotsSection({ teamId, onOpenConversation }: SectionContext & { teamId: string }) {
  const rows = useQuery(agentSessionsQuery(teamId), queryClient).data
  const bots = (rows ?? []).filter(
    (row) => isBotRow(row) && row.isOwner !== false && !row.group && row.kind !== 'channel',
  )

  return (
    <div>
      <SectionHeader
        title={t('Bot settings')}
        description={t(
          'Access, computers, credentials, tools, files and WhatsApp of each Bot open beside its chat.',
        )}
      />
      {!rows && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {rows && bots.length === 0 && <p className="text-[13px] text-tertiary">{t('No Bots yet')}</p>}
      <ul className="divide-y divide-line-control">
        {bots.map((bot) => (
          <li key={bot.sessionId} className={ROW}>
            <span className="min-w-0 truncate text-[13px] text-main">
              {bot.title || t('Bot|deviceApps')}
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onOpenConversation?.(bot.sessionId)}
            >
              {t('Open')}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function EnginesSection() {
  const { engines } = useEngineUpdates()

  return (
    <div>
      <SectionHeader
        title={t('Engines')}
        description={t('The programs your Bots run on this computer, and how they update.')}
      />
      {engines.length === 0 ? (
        <p className="text-[13px] text-tertiary">
          {t('No engine is installed on this computer yet.')}
        </p>
      ) : (
        <EngineUpdatesCard />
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
          {t('Bot engines update in AI and engines.')}
        </span>
        <Button size="sm" variant="secondary" onClick={() => onSelect(ENGINES_SECTION)}>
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

/** The body of a section only Mexerica has, or of one it shows its own way; `fallback` for the rest. */
export function MexericaSettingsSection({
  section,
  fallback,
  ...context
}: SectionContext & { section: string; fallback: ReactNode }) {
  const { teamId } = context

  if (section === SKYBERGA_SECTION) return <DesktopSettings />
  if (section === HELP_SECTION) return <HelpSection {...context} />
  if (section === ENGINES_SECTION) return <EnginesSection />
  if (section === 'device.updates') return <UpdatesWithEngines {...context} />
  if (teamId && section === NOTICES_SECTION)
    return <NoticesSection teamId={teamId} userId={context.userId} />
  if (teamId && section === APPROVALS_SECTION)
    return <ApprovalsSection {...context} teamId={teamId} />
  if (teamId && section === FILES_SECTION) return <FilesSection teamId={teamId} />
  if (teamId && section === BOTS_SECTION) return <BotsSection {...context} teamId={teamId} />

  return <>{fallback}</>
}

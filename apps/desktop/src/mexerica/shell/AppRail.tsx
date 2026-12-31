// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  Blocks,
  Bot,
  CalendarDays,
  Inbox,
  Search,
  HardDrive,
  ListChecks,
  Mail,
  NotebookPen,
  Users,
} from 'lucide-react'

import { SidebarUserEntry } from '../../components/sidebar/header'
import { SidebarInvitations } from '../../components/sidebar/parts'
import { SidebarPageTabs } from '../../components/sidebar/SidebarPageTabs'
import { CountBadge } from '../../components/ui/count-badge'
import { t } from '../../i18n'
import { BERGA_TOWER_PAGE } from '../berga/page'
import { MailFailedMark } from '../mail/MailFailedMark'

import { RailButton } from './RailButton'
import { UpdateRailEntry } from '../desktop-updates/UpdateRailEntry'
import { PlanMenuItem } from './PlanMenuItem'
import { ProfileNews } from './ProfileNews'
import { ResourceUseMenuItem } from './ResourceUseMenuItem'
import { loadTeamToolPages } from './team-tool-pages'
import { SkybergaControl } from '../skyberga/SkybergaControl'
import { SkybergaEntry } from './SkybergaEntry'
import { StatsMenuItem } from './StatsMenuItem'
import '../../components/sidebar/sidebar-pages.css'
import './app-rail.css'
import './ardosia.css'

import type { SidebarStatsButtonProps } from '../../components/sidebar/SidebarStatsButton'
import type { SidebarPage } from '../../components/sidebar/swipe-gesture'
import type { SidebarProps } from '../../components/sidebar/types'
import type { ReactNode } from 'react'

/** The rail's width in px; the list and its resize handle start after it. */
export const RAIL_WIDTH = 52

export type AppRailProps = Pick<
  SidebarProps,
  | 'user'
  | 'onOpenUserSettings'
  | 'onLogout'
  | 'pendingInvitations'
  | 'onAcceptInvitation'
  | 'onRejectInvitation'
> & {
  /** The Bots, Tasks and Inbox tabs; left out with no team. */
  teamNavigation?: 'footer' | 'apps' | 'rail'
  onSearch?: () => void
  tabs?: {
    page: SidebarPage
    onPage: (page: SidebarPage) => void
    counts: readonly [number, number, number]
    /** Whether the pages the tabs control are shown; not while a scope is. */
    panels?: boolean
  }
  /** BERGA's fixed entry, above the tabs; left out where the server has no BERGA. */
  berga?: ReactNode
  stats?: SidebarStatsButtonProps
  /** The person's teams, to switch between in the profile menu. */
  teams?: SidebarProps['teamSegment']
  /** The team Skyberga opens in; left out with no team. */
  skybergaTeam?: string
  drive?: { active: boolean; onOpen: () => void }
  calendar?: { active: boolean; onOpen: () => void }
  sharedTasks?: { active: boolean; onOpen: () => void }
  personalTasks?: { active: boolean; onOpen: () => void }
  people?: { active: boolean; onOpen: () => void }
  notes?: { active: boolean; onOpen: () => void }
  /** `failed`: the server could not be asked about E-mail, which the page offers to try again. */
  mail?: { active: boolean; failed?: boolean; onOpen: () => void }
  resourceMonitor?: { active: boolean; onOpen: () => void }
  /** Connectors, Plugins and Marketplace: whether one is shown, and opening Connectors. */
  catalog?: { active: boolean; onOpen: () => void }
}

/**
 * The column of icons left of the list, under the top bar. It stays when the
 * list collapses. On top: the page tabs. At the foot: Catalog, pending
 * invitations and the profile, whose menu is the way into Settings, the theme, usage and help.
 */
export function AppRail({
  berga,
  skybergaTeam,
  teams,
  tabs,
  teamNavigation = 'rail',
  onSearch,
  stats,
  calendar,
  sharedTasks,
  personalTasks,
  people,
  notes,
  mail,
  drive,
  catalog,
  resourceMonitor,
  user,
  onOpenUserSettings,
  onLogout,
  pendingInvitations = [],
  onAcceptInvitation,
  onRejectInvitation,
}: AppRailProps) {
  const tasksEntry =
    personalTasks?.active || sharedTasks?.active
      ? personalTasks?.active
        ? personalTasks
        : sharedTasks
      : (personalTasks ?? sharedTasks)

  return (
    // `sidebar-surface` is surface.canvas (--color-appBg), like the desk beside
    // the list card, and in light mode just as translucent over the window's
    // vibrancy, so rail, desk and the gaps round the card read as one canvas.
    <div
      data-app-rail=""
      data-personal-tasks-rail={personalTasks ? '' : undefined}
      style={{ width: RAIL_WIDTH }}
      className="sidebar-surface relative z-50 flex shrink-0 flex-col items-center gap-1 py-2"
    >
      {berga}
      {!berga && tabs && teamNavigation === 'apps' && (
        <RailButton
          icon={<Bot strokeWidth={1.8} aria-hidden />}
          label={t('Conversations')}
          onClick={() => tabs.onPage(0)}
        />
      )}
      {onSearch && (
        <RailButton
          icon={<Search strokeWidth={1.8} aria-hidden />}
          label={t('Search')}
          shortcut="mod+k"
          onClick={onSearch}
        />
      )}
      {tabs && teamNavigation !== 'rail' && (
        <RailButton
          data-tour-target="inbox"
          icon={<Inbox strokeWidth={1.8} aria-hidden />}
          label={t('Inbox')}
          aria-pressed={stats?.active === 'team.inbox'}
          badge={
            tabs.counts[2] > 0 && (
              <CountBadge
                size="sm"
                tone="attention"
                count={tabs.counts[2]}
                className="absolute -end-0.5 -top-0.5"
              />
            )
          }
          onClick={() => tabs.onPage(2)}
        />
      )}
      {tabs && teamNavigation !== 'footer' && (
        <SidebarPageTabs
          orientation="vertical"
          shortcutsOnly={teamNavigation === 'apps'}
          {...tabs}
          panels={
            stats?.active === 'team.home' ||
            calendar?.active ||
            sharedTasks?.active ||
            personalTasks?.active ||
            people?.active ||
            notes?.active ||
            mail?.active ||
            resourceMonitor?.active ||
            catalog?.active ||
            drive?.active ||
            stats?.active === BERGA_TOWER_PAGE
              ? false
              : tabs.panels
          }
        />
      )}
      {calendar && (
        <RailButton
          label={t('Automation calendar')}
          icon={<CalendarDays strokeWidth={1.8} aria-hidden />}
          aria-pressed={calendar.active}
          onClick={calendar.onOpen}
        />
      )}
      {tasksEntry && (
        <RailButton
          label={personalTasks ? t('My tasks') : t('Shared tasks')}
          className="personal-tasks-rail-button"
          icon={<ListChecks strokeWidth={1.8} aria-hidden />}
          aria-pressed={Boolean(personalTasks?.active || sharedTasks?.active)}
          onClick={tasksEntry.onOpen}
        />
      )}
      {people && (
        <RailButton
          label={t('People')}
          icon={<Users strokeWidth={1.8} aria-hidden />}
          aria-pressed={people.active}
          onClick={people.onOpen}
        />
      )}
      {notes && (
        <RailButton
          label={t('Notes')}
          icon={<NotebookPen strokeWidth={1.8} aria-hidden />}
          aria-pressed={notes.active}
          onClick={notes.onOpen}
        />
      )}
      {mail && (
        <RailButton
          label={mail.failed ? t("Email didn't load.") : t('Email')}
          icon={<Mail strokeWidth={1.8} aria-hidden />}
          badge={mail.failed && <MailFailedMark />}
          aria-pressed={mail.active}
          onClick={mail.onOpen}
        />
      )}
      {drive && (
        <RailButton
          label={t('Drive')}
          icon={<HardDrive strokeWidth={1.8} aria-hidden />}
          aria-pressed={drive.active}
          onClick={drive.onOpen}
        />
      )}
      <div className="flex-1" />
      <UpdateRailEntry />
      <SkybergaEntry />
      {skybergaTeam && <SkybergaControl key={skybergaTeam} teamId={skybergaTeam} />}
      {catalog && (
        <RailButton
          data-tour-target="connectors"
          label={t('Catalog')}
          icon={<Blocks strokeWidth={1.8} aria-hidden />}
          aria-pressed={catalog.active}
          onPointerEnter={() => void loadTeamToolPages()}
          onFocus={() => void loadTeamToolPages()}
          onClick={catalog.onOpen}
        />
      )}
      {pendingInvitations.length > 0 && (
        <SidebarInvitations
          invitations={pendingInvitations}
          onAccept={onAcceptInvitation}
          onReject={onRejectInvitation}
        />
      )}
      {user && (
        <div data-tour-target="settings" className="relative">
          <SidebarUserEntry
            compact
            user={user}
            teams={teams}
            onOpenUserSettings={onOpenUserSettings}
            onLogout={onLogout}
            usage={
              (stats || resourceMonitor) && (
                <>
                  {stats && <PlanMenuItem />}
                  {stats && <StatsMenuItem onSelect={stats.onSelect} />}
                  {resourceMonitor && <ResourceUseMenuItem onOpen={resourceMonitor.onOpen} />}
                </>
              )
            }
          />
          <ProfileNews />
        </div>
      )}
    </div>
  )
}

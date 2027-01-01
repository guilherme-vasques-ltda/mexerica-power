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

import { SidebarPageTabs } from '../../components/sidebar/SidebarPageTabs'
import { CountBadge } from '../../components/ui/count-badge'
import { t } from '../../i18n'
import { BERGA_TOWER_PAGE } from '../berga/page'
import { BRAND_SYMBOL } from '../brandAssets'
import { RailInvitations } from '../berga/screen/rail/RailInvitations'
import { RailNamesContext } from '../berga/screen/rail/railNames'
import { RailProfile } from '../berga/screen/rail/RailProfile'
import { MailFailedMark } from '../mail/MailFailedMark'

import { RailButton } from './RailButton'
import { UpdateRailEntry } from '../desktop-updates/UpdateRailEntry'
import { PlanMenuItem } from './PlanMenuItem'
import { ResourceUseMenuItem } from './ResourceUseMenuItem'
import { loadTeamToolPages } from './team-tool-pages'
import { SkybergaControl } from '../skyberga/SkybergaControl'
import { SkybergaEntry } from './SkybergaEntry'
import { StatsMenuItem } from './StatsMenuItem'
import '../../components/sidebar/sidebar-pages.css'
import './app-rail.css'
import './ardosia.css'
import '../berga/screen/rail/column.css'

import type { SidebarStatsButtonProps } from '../../components/sidebar/SidebarStatsButton'
import type { SidebarPage } from '../../components/sidebar/swipe-gesture'
import type { SidebarProps } from '../../components/sidebar/types'
import type { ReactNode } from 'react'

/** The rail's width in px; the list and its resize handle start after it. */
export const RAIL_WIDTH = 52
export const NAMED_RAIL_WIDTH = 76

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
  /** Berga's new screen: all tabs here, names under icons, and BERGA's notice on Conversations. */
  column?: {
    named: boolean
    docked: boolean
    withNotice: (draw: (notice: ReactNode) => ReactNode) => ReactNode
  }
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
  column,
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
  const pages = [calendar, tasksEntry, people, notes, mail, drive, catalog, resourceMonitor]
  const elsewhere =
    ['team.home', BERGA_TOWER_PAGE].includes(stats?.active ?? '') ||
    pages.some((page) => page?.active)
  const named = Boolean(column?.named)
  const search = onSearch && !column?.docked && (
    <RailButton
      icon={<Search strokeWidth={1.8} aria-hidden />}
      label={t('Search')}
      name={t('Search')}
      shortcut="mod+k"
      onClick={onSearch}
    />
  )
  const pageTabs = (notice?: ReactNode) =>
    tabs && (
      <SidebarPageTabs
        orientation="vertical"
        shortcutsOnly={!column && teamNavigation === 'apps'}
        bots={
          column && {
            icon: <img data-public-media="" src={BRAND_SYMBOL} alt="" className="size-[22px]" />,
            mark: notice,
          }
        }
        {...tabs}
        inboxLabel={named ? t('Inbox|team footer') : undefined}
        panels={elsewhere ? false : tabs.panels}
      />
    )

  const rail = (
    // `sidebar-surface` is surface.canvas (--color-appBg), like the desk beside
    // the list card, and in light mode just as translucent over the window's
    // vibrancy, so rail, desk and the gaps round the card read as one canvas.
    <div
      data-app-rail=""
      data-personal-tasks-rail={personalTasks ? '' : undefined}
      data-rail-named={named ? '' : undefined}
      style={{ width: named ? NAMED_RAIL_WIDTH : RAIL_WIDTH }}
      className="sidebar-surface relative z-50 flex shrink-0 flex-col items-center gap-1 py-2"
    >
      {berga}
      {!berga && !column && tabs && teamNavigation === 'apps' && (
        <RailButton
          icon={<Bot strokeWidth={1.8} aria-hidden />}
          label={t('Conversations')}
          onClick={() => tabs.onPage(0)}
        />
      )}
      {!column && search}
      {!column && tabs && teamNavigation !== 'rail' && (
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
      {column ? column.withNotice(pageTabs) : teamNavigation !== 'footer' && pageTabs()}
      {calendar && (
        <RailButton
          label={t('Automation calendar')}
          name={t('Automations')}
          icon={<CalendarDays strokeWidth={1.8} aria-hidden />}
          aria-pressed={calendar.active}
          onClick={calendar.onOpen}
        />
      )}
      {tasksEntry && (
        <RailButton
          label={personalTasks ? t('My tasks') : t('Shared tasks')}
          name={t('To-dos|rail')}
          className="personal-tasks-rail-button"
          icon={<ListChecks strokeWidth={1.8} aria-hidden />}
          aria-pressed={Boolean(personalTasks?.active || sharedTasks?.active)}
          onClick={tasksEntry.onOpen}
        />
      )}
      {people && (
        <RailButton
          label={t('People')}
          name={t('People')}
          icon={<Users strokeWidth={1.8} aria-hidden />}
          aria-pressed={people.active}
          onClick={people.onOpen}
        />
      )}
      {notes && (
        <RailButton
          label={t('Notes')}
          name={t('Notes')}
          icon={<NotebookPen strokeWidth={1.8} aria-hidden />}
          aria-pressed={notes.active}
          onClick={notes.onOpen}
        />
      )}
      {mail && (
        <RailButton
          label={mail.failed ? t("Email didn't load.") : t('Email')}
          name={t('Email')}
          icon={<Mail strokeWidth={1.8} aria-hidden />}
          badge={mail.failed && <MailFailedMark />}
          aria-pressed={mail.active}
          onClick={mail.onOpen}
        />
      )}
      {drive && (
        <RailButton
          label={t('Drive')}
          name={t('Drive')}
          icon={<HardDrive strokeWidth={1.8} aria-hidden />}
          aria-pressed={drive.active}
          onClick={drive.onOpen}
        />
      )}
      {column && search}
      <div className="flex-1" />
      <UpdateRailEntry />
      {!column && <SkybergaEntry />}
      {skybergaTeam && <SkybergaControl key={skybergaTeam} teamId={skybergaTeam} />}
      {catalog && (
        <RailButton
          data-tour-target="connectors"
          label={t('Catalog')}
          name={t('Catalog')}
          icon={<Blocks strokeWidth={1.8} aria-hidden />}
          aria-pressed={catalog.active}
          onPointerEnter={() => void loadTeamToolPages()}
          onFocus={() => void loadTeamToolPages()}
          onClick={catalog.onOpen}
        />
      )}
      {pendingInvitations.length > 0 && (
        <RailInvitations
          invitations={pendingInvitations}
          onAccept={onAcceptInvitation}
          onReject={onRejectInvitation}
        />
      )}
      {user && (
        <RailProfile
          skyberga={Boolean(column)}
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
      )}
    </div>
  )

  return <RailNamesContext.Provider value={named}>{rail}</RailNamesContext.Provider>
}

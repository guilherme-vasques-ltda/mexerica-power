// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  Activity,
  CalendarDays,
  HardDrive,
  ListChecks,
  Mail,
  NotebookPen,
  Plug,
  Puzzle,
  Users,
} from 'lucide-react'

import { SidebarUserEntry } from '../../components/sidebar/header'
import { SidebarInvitations } from '../../components/sidebar/parts'
import { SidebarPageTabs } from '../../components/sidebar/SidebarPageTabs'
import { t } from '../../i18n'
import { BERGA_TOWER_PAGE } from '../berga/page'

import { RailButton } from './RailButton'
import { SettingsMenu } from './SettingsMenu'
import { SkybergaRailToggle } from './SkybergaRailToggle'
import { StatsMenuItem } from './StatsMenuItem'
import '../../components/sidebar/sidebar-pages.css'
import './app-rail.css'
import './ardosia.css'

import type { SettingsMenuProps } from './SettingsMenu'
import type { SidebarStatsButtonProps } from '../../components/sidebar/SidebarStatsButton'
import type { SidebarPage } from '../../components/sidebar/swipe-gesture'
import type { SidebarProps } from '../../components/sidebar/types'
import type { ReactNode } from 'react'

/** The rail's width in px; the list and its resize handle start after it. */
export const RAIL_WIDTH = 52

export type AppRailProps = SettingsMenuProps &
  Pick<
    SidebarProps,
    | 'user'
    | 'onOpenUserSettings'
    | 'onLogout'
    | 'pendingInvitations'
    | 'onAcceptInvitation'
    | 'onRejectInvitation'
  > & {
    /** The Bots, Tasks and Inbox tabs; left out with no team. */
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
    drive?: { active: boolean; onOpen: () => void }
    calendar?: { active: boolean; onOpen: () => void }
    sharedTasks?: { active: boolean; onOpen: () => void }
    personalTasks?: { active: boolean; onOpen: () => void }
    people?: { active: boolean; onOpen: () => void }
    notes?: { active: boolean; onOpen: () => void }
    mail?: { active: boolean; onOpen: () => void }
    plugins?: { active: boolean; onOpen: () => void }
    resourceMonitor?: { active: boolean; onOpen: () => void }
    /** The Connectors page: whether it is shown, and opening it. Left out with no team. */
    connectors?: { open: boolean; onOpen: () => void }
  }

/**
 * The column of icons left of the list, under the top bar. It stays when the
 * list collapses. On top: the page tabs and Stats. At the foot: Connectors,
 * Settings, pending invitations and the profile, the
 * controls the list's footer and tab row used to hold.
 */
export function AppRail({
  berga,
  tabs,
  stats,
  calendar,
  sharedTasks,
  personalTasks,
  people,
  notes,
  mail,
  drive,
  connectors,
  plugins,
  resourceMonitor,
  user,
  onOpenUserSettings,
  onLogout,
  pendingInvitations = [],
  onAcceptInvitation,
  onRejectInvitation,
  ...settings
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
      {tabs && (
        <SidebarPageTabs
          orientation="vertical"
          {...tabs}
          panels={
            stats?.active === 'team.home' ||
            calendar?.active ||
            sharedTasks?.active ||
            personalTasks?.active ||
            people?.active ||
            notes?.active ||
            mail?.active ||
            plugins?.active ||
            resourceMonitor?.active ||
            connectors?.open ||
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
          label={t('Email')}
          icon={<Mail strokeWidth={1.8} aria-hidden />}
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
      <SkybergaRailToggle />
      {resourceMonitor && (
        <RailButton
          label={t('Bot resource use')}
          icon={<Activity strokeWidth={1.8} aria-hidden />}
          aria-pressed={resourceMonitor.active}
          onClick={resourceMonitor.onOpen}
        />
      )}
      {plugins && (
        <RailButton
          label={t('Plugins')}
          icon={<Puzzle strokeWidth={1.8} aria-hidden />}
          aria-pressed={plugins.active}
          onClick={plugins.onOpen}
        />
      )}
      {connectors && (
        <RailButton
          data-tour-target="connectors"
          label={t('Connectors')}
          icon={<Plug strokeWidth={1.8} />}
          aria-pressed={connectors.open}
          onClick={connectors.onOpen}
        />
      )}
      <SettingsMenu {...settings} onOpenUserSettings={onOpenUserSettings} />
      {pendingInvitations.length > 0 && (
        <SidebarInvitations
          invitations={pendingInvitations}
          onAccept={onAcceptInvitation}
          onReject={onRejectInvitation}
        />
      )}
      {user && (
        <SidebarUserEntry
          compact
          user={user}
          onOpenUserSettings={onOpenUserSettings}
          onLogout={onLogout}
          pages={stats && <StatsMenuItem onSelect={stats.onSelect} />}
        />
      )}
    </div>
  )
}

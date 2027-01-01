// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  Activity,
  BookOpen,
  FileText,
  HardDrive,
  CalendarDays,
  ChartNoAxesColumn,
  FolderOpen,
  Inbox,
  Mail,
  MessagesSquare,
  Archive,
  SquarePen,
  Brain,
  ChartLine,
  ClipboardList,
  Cloud,
  HeartPulse,
  Globe,
  Monitor,
  Terminal,
  Network,
  Palette,
  Puzzle,
  Smartphone,
  Store,
  FolderKanban,
  ListTodo,
  ListChecks,
  NotebookPen,
  Users,
} from 'lucide-react'

import { t } from '../i18n/index.ts'
import { CAPY_CAPTAIN_PAGE } from '../mexerica/bot-bridge/capy-page.ts'
import { BERGA_TOWER_NAV_ITEM } from '../mexerica/berga/nav.ts'
import { BERGA_TOWER_PAGE } from '../mexerica/berga/page.ts'
import { offeredHere } from '../mexerica/computer/here.ts'
import { DEVICE_APPS_PAGE } from '../mexerica/device-apps/page.ts'
import { MAIL_PAGE } from '../mexerica/mail/page.ts'
import { MARKETPLACE_PAGE } from '../mexerica/marketplace/page.ts'
import { PERSONAL_NOTES_PAGE } from '../mexerica/personal-notes/contract.ts'
import { PERSONAL_PEOPLE_PAGE } from '../mexerica/personal-people/contract.ts'
import { SHARED_TASKS_PAGE } from '../mexerica/shared-tasks/contract.ts'
import { PERSONAL_TASKS_PAGE } from '../mexerica/personal-tasks/contract.ts'
import { RESOURCE_MONITOR_PAGE } from '../mexerica/resource-monitor/contract.ts'

import type { LucideIcon } from 'lucide-react'

export type TeamOverviewNavItem = {
  key: string
  label: string
  icon: LucideIcon
}

/** Keyboard shortcut hinted in a sidebar row's hover tooltip, by nav key. */
export const SIDEBAR_ITEM_SHORTCUTS: Partial<Record<string, string>> = {
  'team.agent': 'mod+n',
}

const NEW_CHAT_NAV_ITEM: TeamOverviewNavItem = {
  key: 'team.agent',
  label: t('New Bot'),
  icon: SquarePen,
}

/** Connectors opens as a dialog over the current page, never as a page; its
 *  key still names it in the sidebar, ⌘K and old links. */
export const CONNECTORS_NAV_ITEM: TeamOverviewNavItem = {
  key: 'team.integrations',
  label: t('Connectors'),
  icon: Cloud,
}

/** Team pages hosted in Team Settings. Their keys still name them in links and ⌘K. */
export const TEAM_SETTINGS_PAGE_NAV_ITEMS: TeamOverviewNavItem[] = [
  { key: 'team.agents', label: t('Computers'), icon: Monitor },
  { key: 'team.agent-skills', label: t('Skills'), icon: BookOpen },
  { key: 'team.agent-memories', label: t('Memories'), icon: Brain },
]

/** Opened from the foot of the sidebar's Chats list, not from the nav rows. */
export const ARCHIVED_CHATS_NAV_ITEM: TeamOverviewNavItem = {
  key: 'team.archived-chats',
  label: t('Archive'),
  icon: Archive,
}

const LEGACY_INBOX_NAV_ITEM: TeamOverviewNavItem = {
  key: 'team.inbox',
  label: t('Inbox'),
  icon: Inbox,
}

export const HOME_NAV_ITEM: TeamOverviewNavItem = {
  key: 'team.home',
  label: t('Stats'),
  icon: ChartNoAxesColumn,
}

export const DRIVE_NAV_ITEMS = [
  { key: 'team.drive', label: t('Drive'), icon: HardDrive },
  { key: 'team.documents', label: t('Documents'), icon: FileText },
  { key: 'team.wiki', label: t('Wiki'), icon: BookOpen },
] as const

export type DrivePage = (typeof DRIVE_NAV_ITEMS)[number]['key']

export function isDrivePage(active: string): active is DrivePage {
  return DRIVE_NAV_ITEMS.some((item) => item.key === active)
}

export function isFullWidthTeamPage(active: string): boolean {
  return (
    active === 'team.home' ||
    active === PERSONAL_TASKS_PAGE ||
    active === 'team.integrations' ||
    active === 'team.accounts' ||
    active === 'team.plugins' ||
    active === DEVICE_APPS_PAGE ||
    active === MARKETPLACE_PAGE ||
    active === 'team.projects' ||
    active === BERGA_TOWER_PAGE ||
    active === SHARED_TASKS_PAGE ||
    active === PERSONAL_PEOPLE_PAGE ||
    active === PERSONAL_NOTES_PAGE ||
    active === MAIL_PAGE ||
    active === RESOURCE_MONITOR_PAGE ||
    isDrivePage(active)
  )
}

const MAIN_PANE_NAV_ITEMS = [
  ...DRIVE_NAV_ITEMS,
  { key: CAPY_CAPTAIN_PAGE, label: t('Capy Captains'), icon: MessagesSquare },
  { key: RESOURCE_MONITOR_PAGE, label: t('Bot resource use'), icon: Activity },
  { key: 'team.plugins', label: t('Plugins'), icon: Puzzle },
  { key: DEVICE_APPS_PAGE, label: t('Device apps'), icon: Smartphone },
  { key: MARKETPLACE_PAGE, label: t('Marketplace'), icon: Store },
  { key: 'team.projects', label: t('Projects'), icon: FolderKanban },
  { key: SHARED_TASKS_PAGE, label: t('Shared tasks'), icon: ListTodo },
  { key: PERSONAL_PEOPLE_PAGE, label: t('People'), icon: Users },
  { key: PERSONAL_NOTES_PAGE, label: t('Notes'), icon: NotebookPen },
  { key: MAIL_PAGE, label: t('Email'), icon: Mail },
  HOME_NAV_ITEM,
  BERGA_TOWER_NAV_ITEM,
  { key: 'team.schedule', label: t('Automation calendar'), icon: CalendarDays },
  { key: PERSONAL_TASKS_PAGE, label: t('My tasks'), icon: ListChecks },
  ARCHIVED_CHATS_NAV_ITEM,
  LEGACY_INBOX_NAV_ITEM,
  { key: 'team.plans', label: t('Plans'), icon: ClipboardList },
]

/** Pages read beside a conversation, launched from the dock's New Tab page. */
export const TEAM_WORKSPACE_NAV_ITEMS: TeamOverviewNavItem[] = [
  { key: 'team.browser', label: t('Browser'), icon: Globe },
  { key: 'team.files', label: t('Files'), icon: FolderOpen },
  { key: 'team.terminal', label: t('Terminal'), icon: Terminal },
  { key: 'team.architecture', label: t('Architecture'), icon: Network },
  { key: 'team.designs', label: t('Designs'), icon: Palette },
  { key: 'team.monitoring', label: t('Monitoring'), icon: HeartPulse },
].filter((item) => offeredHere(item.key))

/** The sidebar's untitled top section: the chat entry plus Connectors. */
export const TEAM_SIDEBAR_NAV_ITEMS: TeamOverviewNavItem[] = [
  NEW_CHAT_NAV_ITEM,
  CONNECTORS_NAV_ITEM,
]

/**
 * Legacy keys that still reach a live page resolve to its nav item rather than
 * falling off the list: `team.accounts` opens Connectors; retired Triggers opens Inbox.
 */
const TEAM_OVERVIEW_KEY_ALIASES: Record<string, string> = {
  'team.accounts': 'team.integrations',
  'team.triggers': 'team.inbox',
}

/** A renamed page's key as stored by an older build (saved tabs, favorites),
 *  mapped to its current key. */
const RENAMED_TEAM_NAV_KEYS: Record<string, string> = {
  'team.calendar': 'team.schedule',
  'team.cost-management': 'team.dashboards',
  'team.linear-issue': 'team.linear',
}

export function renamedTeamNavKey(key: string): string {
  return RENAMED_TEAM_NAV_KEYS[key] ?? key
}

/** The same rename for a stored in-app path. */
export function renamedTeamPagePath(path: string): string {
  return path.replace(/^(\/teams\/[^/?#]+)\/cost-management(?=[/?#]|$)/u, '$1/dashboards')
}

export function canonicalTeamOverviewKey(active: string): string {
  return TEAM_OVERVIEW_KEY_ALIASES[active] ?? active
}

function navItemIn(
  items: readonly TeamOverviewNavItem[],
  active: string,
): TeamOverviewNavItem | undefined {
  const key = canonicalTeamOverviewKey(active)

  return items.find((item) => item.key === key)
}

export function teamOverviewNavItemFor(active: string): TeamOverviewNavItem | undefined {
  if (active === 'team.home') return HOME_NAV_ITEM
  if (active === 'team.dashboards')
    return { key: active, label: t('Custom boards'), icon: ChartLine }
  if (canonicalTeamOverviewKey(active) === 'team.inbox') return LEGACY_INBOX_NAV_ITEM
  if (active === 'team.desktop') return { key: active, label: t('Desktop'), icon: Monitor }

  return (
    navItemIn(TEAM_SIDEBAR_NAV_ITEMS, active) ??
    navItemIn(TEAM_WORKSPACE_NAV_ITEMS, active) ??
    navItemIn(TEAM_SETTINGS_PAGE_NAV_ITEMS, active) ??
    navItemIn(MAIN_PANE_NAV_ITEMS, active)
  )
}

export function isTeamManagementKey(active: string): boolean {
  return Boolean(navItemIn(MAIN_PANE_NAV_ITEMS, active))
}

export function isTeamWorkspaceKey(active: string): boolean {
  return (
    active === 'team.desktop' ||
    active === 'team.dashboards' ||
    Boolean(navItemIn(TEAM_WORKSPACE_NAV_ITEMS, active))
  )
}

export function isTeamOverviewKey(active: string): boolean {
  return Boolean(teamOverviewNavItemFor(active))
}

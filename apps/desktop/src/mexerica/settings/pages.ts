import {
  BellRing,
  Bot,
  CircleUserRound,
  CreditCard,
  KeyRound,
  LifeBuoy,
  Monitor,
  Palette,
  ShieldCheck,
  Sparkles,
  Users,
  Wrench,
} from 'lucide-react'

import { t } from '../../i18n/index.ts'
import { MANAGEMENT_SECTION } from '../admin/settings-nav.ts'
import { ACTION_APPROVAL_SECTION } from '../approval-default/mode.ts'
import { BOTS_SECTION } from '../bot-settings/route.ts'
import { MEMORY_SETTINGS_SECTION } from '../memory-center/settings-route.ts'
import { OUTSIDE_CHECK_SECTION } from '../outside-check/settings-nav.ts'
import { BOT_REACTIONS_SECTION } from '../reactions/settings-nav.ts'
import { SKYBERGA_SECTION } from '../skyberga/desktop-bridge.ts'

import {
  APPEARANCE_SECTION,
  APPROVALS_SECTION,
  CONNECTED_APPS_SECTION,
  FILES_SECTION,
  HELP_SECTION,
  KEYS_SECTION,
  NOTICES_SECTION,
  PAGES_SECTION,
  PROJECTS_SECTION,
  WIKI_SECTION,
} from './section-keys.ts'

import type { SettingsNavGroup, SettingsNavItem } from '../../views/settings/settingsNav'

/** One page of the Settings list. */
export type SettingsPageDef = {
  /** A section, whose screen is part of the page, or a `page.*` key for a page that only lists. */
  key: string
  title: string
  icon: SettingsNavItem['icon']
  /** The heading it sits under in the list. */
  group: string
  /** Sections that open from the page. */
  rows?: string[]
  /** Sections listed only in the Complete mode, or after "Show more options". */
  more?: string[]
  /** In the list only in the Complete mode. */
  full?: true
  /** Not in the list: its sections belong elsewhere in the app, and the search still finds them. */
  searchOnly?: true
}

const YOU = t('You')
const BOTS = t('Your Bots')
const TEAM = t('Team')

/** The Settings list. The modes only show more or less of it: nothing changes place. */
export const SETTINGS_PAGES: readonly SettingsPageDef[] = [
  { key: 'account.profile', title: t('Account'), icon: CircleUserRound, group: YOU },
  { key: APPEARANCE_SECTION, title: t('Appearance'), icon: Palette, group: YOU },
  { key: NOTICES_SECTION, title: t('Notices and focus'), icon: BellRing, group: YOU },
  {
    key: 'page.security',
    title: t('Privacy and security'),
    icon: ShieldCheck,
    group: YOU,
    rows: ['account.authentication', 'account.devices', 'device.privacy', CONNECTED_APPS_SECTION],
  },
  {
    key: ACTION_APPROVAL_SECTION,
    title: t('Bots'),
    icon: Bot,
    group: BOTS,
    rows: [BOTS_SECTION, MEMORY_SETTINGS_SECTION, BOT_REACTIONS_SECTION],
    more: [APPROVALS_SECTION, OUTSIDE_CHECK_SECTION],
  },
  {
    key: 'page.ai',
    title: t('AI and voice'),
    icon: Sparkles,
    group: BOTS,
    rows: ['device.connectAi', 'account.voice', 'account.research', 'account.images'],
  },
  {
    key: KEYS_SECTION,
    title: t('Keys and passwords'),
    icon: KeyRound,
    group: BOTS,
    rows: ['account.vault'],
  },
  {
    key: 'page.computers',
    title: t('Computers'),
    icon: Monitor,
    group: BOTS,
    rows: ['device.localExec', 'device.deviceApps', SKYBERGA_SECTION, 'workspace.computers'],
  },
  {
    key: 'workspace.general',
    title: t('People'),
    icon: Users,
    group: TEAM,
    rows: ['workspace.members'],
  },
  {
    key: 'page.plan',
    title: t('Plan and usage'),
    icon: CreditCard,
    group: TEAM,
    rows: ['workspace.billing', FILES_SECTION],
  },
  { key: HELP_SECTION, title: t('Help'), icon: LifeBuoy, group: '' },
  {
    key: 'page.advanced',
    title: t('Advanced'),
    icon: Wrench,
    group: '',
    rows: ['preferences.localSetup', 'workspace.webhooks', 'workspace.audit', MANAGEMENT_SECTION],
    full: true,
  },
  {
    key: 'page.elsewhere',
    title: t('Elsewhere in the app'),
    icon: Wrench,
    group: '',
    rows: [WIKI_SECTION, PROJECTS_SECTION, PAGES_SECTION, 'workspace.skills', 'workspace.archived'],
    searchOnly: true,
  },
]

/** One plain line under each section's name on its page. */
export const SECTION_HINTS: Partial<Record<string, string>> = {
  [BOTS_SECTION]: t('Name, instructions, connections and tools of each Bot.'),
  [MEMORY_SETTINGS_SECTION]: t('What your Bots remember and the rules they follow.'),
  [BOT_REACTIONS_SECTION]: t('Whether your Bots react to messages and use emoji.'),
  [APPROVALS_SECTION]: t('What your Bots may do without asking you.'),
  [OUTSIDE_CHECK_SECTION]: t('An AI looks for orders hidden in what your Bots read.'),
  'device.connectAi': t('The AI your Bots use, and the plans you already pay for.'),
  'account.voice': t('Microphone, dictation, reading aloud and live calls.'),
  'account.research': t('The service your Bots use to search the web.'),
  'account.images': t('The service your Bots use to create images.'),
  'account.vault': t('Passwords your Bots can use without seeing them.'),
  'workspace.members': t('Who is in the team and who can change it.'),
  'workspace.billing': t('Your plan, your credits and your invoices.'),
  [FILES_SECTION]: t('How much space your files take and where new ones go.'),
  'device.localExec': t('Its name and what your Bots did on it.'),
  'device.deviceApps': t('Which apps on your devices your Bots can use.'),
  [SKYBERGA_SECTION]: t('Berga sees the screen and uses the computer with you.'),
  'workspace.computers': t('Every connected computer and what your Bots can do on each one.'),
  'account.authentication': t('How you confirm it’s you when you sign in'),
  'account.devices': t('Where your account is open now.'),
  'device.privacy': t('What this computer sends, and hiding data when you share the screen.'),
  [CONNECTED_APPS_SECTION]: t('See which apps can read your Bots and end their access.'),
  'preferences.localSetup': t('Your skills and rules from other AI apps on this computer.'),
  'workspace.webhooks': t('Other systems start a Bot by themselves.'),
  'workspace.audit': t('Everything done in the team, with date and author.'),
  [MANAGEMENT_SECTION]: t('For whoever runs this Mexerica server.'),
}

export function pageOf(section: string): SettingsPageDef | undefined {
  return SETTINGS_PAGES.find(
    ({ key, rows, more }) => key === section || rows?.includes(section) || more?.includes(section),
  )
}

/** The list to browse: one line per page that has something behind it, under its heading. */
export function settingsPageList(
  offered: SettingsNavGroup[],
  { full, section, teamName }: { full: boolean; section: string; teamName?: string },
): SettingsNavGroup[] {
  const current = pageOf(section)
  const list: SettingsNavGroup[] = []

  for (const page of SETTINGS_PAGES) {
    if (page.searchOnly || !offered.some((group) => group.page === page.key)) continue
    if (page.full && !full && page !== current) continue
    const item = { key: page.key, label: page.title, icon: page.icon }
    const title =
      page.group === TEAM && teamName ? t('Team: {name}', { name: teamName }) : page.group
    const last = list.at(-1)

    if (last?.title === title) last.items.push(item)
    else list.push({ title, items: [item] })
  }

  return [...list, ...offered.filter((group) => !group.page)]
}

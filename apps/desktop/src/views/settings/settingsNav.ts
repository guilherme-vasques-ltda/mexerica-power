// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import {
  Archive,
  BookOpen,
  Brain,
  CircleUserRound,
  CreditCard,
  LockKeyhole,
  Monitor,
  MonitorSmartphone,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  SquareTerminal,
  SunMedium,
  Users,
  Vault,
  Webhook,
} from 'lucide-react'

import { locale, t } from '../../i18n/index.ts'
import {
  MEMORY_SETTINGS_SECTION,
  memorySettingsSearchTargets,
} from '../../mexerica/memory-center/settings-route.ts'

import type { LucideIcon } from 'lucide-react'

export type SettingsScope = 'user' | 'team'

export type SettingsNavItem = {
  key: string
  label: string
  icon: LucideIcon
  /** Other words the search box finds this section by. */
  keywords?: string[]
  searchTargets?: { key: string; keywords: string[] }[]
  searchTarget?: string
}

export type SettingsNavGroup = {
  title: string
  /** The Settings page these sections are on. */
  page?: string
  items: SettingsNavItem[]
}

export const USER_SETTINGS_DEFAULT_SECTION = 'account.profile'
export const TEAM_SETTINGS_DEFAULT_SECTION = 'workspace.general'
export const MY_PREFERENCES_DEFAULT_SECTION = 'preferences.instructions'

/** Team pages that live in Settings, by the workspace page key their links resolve to. */
const SETTINGS_SECTION_FOR_PAGE: Partial<Record<string, string>> = {
  'team.agents': 'workspace.computers',
  'team.agent-skills': 'workspace.skills',
  'team.agent-memories': MEMORY_SETTINGS_SECTION,
  'team.billing': 'workspace.billing',
}

export function settingsSectionForPage(key: string): string | undefined {
  return SETTINGS_SECTION_FOR_PAGE[key]
}

/**
 * Where a link to a page hosted in Settings lands: the section, its search, and
 * the team whose Settings it opens. Undefined when the page is not in Settings;
 * null when the link names a team the viewer is not in, so nothing opens.
 */
export function settingsLinkTarget(
  navigation: { active: string; scope: { teamId: string }; filter?: string },
  teamIds: readonly string[],
): { section: string; filter?: string; teamId: string } | null | undefined {
  const section = settingsSectionForPage(navigation.active)

  if (!section) return undefined
  const { teamId } = navigation.scope

  return teamIds.includes(teamId) ? { section, filter: navigation.filter, teamId } : null
}

const TEAM_GROUPS: SettingsNavGroup[] = [
  {
    title: t('Team'),
    items: [
      { key: 'workspace.general', label: t('General'), icon: Settings },
      { key: 'workspace.computers', label: t('Computers'), icon: Monitor },
      { key: 'workspace.members', label: t('Members'), icon: Users },
      { key: 'workspace.billing', label: t('Billing'), icon: CreditCard },
      { key: 'workspace.skills', label: t('Skills'), icon: BookOpen },
      {
        key: MEMORY_SETTINGS_SECTION,
        label: t('Memories and instructions'),
        icon: Brain,
        searchTargets: memorySettingsSearchTargets(),
      },
      { key: 'workspace.webhooks', label: t('Webhooks'), icon: Webhook },
      { key: 'workspace.archived', label: t('Archived'), icon: Archive },
      { key: 'workspace.audit', label: t('Audit log'), icon: ScrollText },
    ],
  },
  {
    title: t('My preferences'),
    items: [{ key: 'preferences.localSetup', label: t('Sync my setup'), icon: RefreshCw }],
  },
]

const USER_GROUPS: SettingsNavGroup[] = [
  {
    title: t('Account'),
    items: [
      { key: 'account.profile', label: t('Profile'), icon: CircleUserRound },
      { key: 'account.devices', label: t('Signed-in devices'), icon: MonitorSmartphone },
      {
        key: 'account.authentication',
        label: t('Authentication'),
        icon: LockKeyhole,
        keywords: [t('Sign-in methods'), t('Two-factor authentication'), 'Google', 'Apple'],
      },
      { key: 'account.vault', label: t('Vault'), icon: Vault },
    ],
  },
  {
    title: t('This computer'),
    items: [
      { key: 'device.appearance', label: t('Appearance'), icon: SunMedium },
      { key: 'device.localExec', label: t('Local exec'), icon: SquareTerminal },
      {
        key: 'device.privacy',
        label: t('Privacy'),
        icon: ShieldCheck,
        // Found by what its switch turns off, and by the English words in any language.
        keywords: [
          t('Send crash reports'),
          t('Send usage data'),
          'usage data',
          'crash reports',
          'analytics',
          'telemetry',
        ],
      },
    ],
  },
]

export function settingsNavGroups(scope: SettingsScope): SettingsNavGroup[] {
  return scope === 'user' ? USER_GROUPS : TEAM_GROUPS
}

function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

const wordSegments = new Intl.Segmenter(locale, { granularity: 'word' })

function searchWords(text: string): string[] {
  return Array.from(wordSegments.segment(text))
    .filter(({ isWordLike }) => isWordLike)
    .map(({ segment }) => segment)
}

function matchesWordStarts(text: string, terms: string[]): boolean {
  if (terms.length < 2) return false
  const words = searchWords(text)

  return terms.every((term) => {
    const index = words.findIndex((word) => word.startsWith(term))

    if (index < 0) return false
    words.splice(index, 1)

    return true
  })
}

function matchRank(phrases: string[], needle: string, terms: string[]): number {
  let rank = Infinity

  for (const phrase of phrases) {
    const text = normalizeSearch(phrase)

    if (text === needle) return 0
    if (text.startsWith(needle)) rank = Math.min(rank, 1)
    else if (text.includes(needle)) rank = Math.min(rank, 2)
    else if (matchesWordStarts(text, terms)) rank = Math.min(rank, 3)
  }

  return rank
}

export function filterSettingsNavGroups(
  groups: SettingsNavGroup[],
  query: string,
): SettingsNavGroup[] {
  const needle = normalizeSearch(query.trim())

  if (!needle) return groups
  const terms = searchWords(needle).sort((a, b) => b.length - a.length)

  return groups
    .flatMap((group) => {
      const matches = group.items
        .flatMap((item) => {
          const target = item.searchTargets
            ?.map(({ key, keywords }) => ({ key, rank: matchRank(keywords, needle, terms) }))
            .sort((a, b) => a.rank - b.rank)[0]
          const labelRank = matchRank([item.label], needle, terms)
          const targetMatch =
            target && Number.isFinite(target.rank) && target.rank <= labelRank ? target : undefined
          const rank = Math.min(
            labelRank,
            matchRank(item.keywords ?? [], needle, terms),
            targetMatch?.rank ?? Infinity,
          )

          if (!Number.isFinite(rank)) return []

          return [{ item: targetMatch ? { ...item, searchTarget: targetMatch.key } : item, rank }]
        })
        .sort((a, b) => a.rank - b.rank)

      return matches.length === 0
        ? []
        : [{ group: { ...group, items: matches.map(({ item }) => item) }, rank: matches[0].rank }]
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ group }) => group)
}

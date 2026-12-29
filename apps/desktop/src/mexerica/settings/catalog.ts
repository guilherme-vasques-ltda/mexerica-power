// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; Connected apps adds its lines */
import {
  Accessibility,
  Bell,
  Bot,
  BookOpen,
  FolderGit2,
  FolderOpen,
  LifeBuoy,
  ListChecks,
  PanelsTopLeft,
  Plug,
  Shield,
  ShieldCheck,
} from 'lucide-react'

import { t } from '../../i18n/index.ts'
import { ACTION_APPROVAL_SECTION } from '../approval-default/mode.ts'
import { BERGA_NAME } from '../berga/name.ts'
import { BOTS_SECTION, resolveBotEditor } from '../bot-settings/route.ts'
import { STORAGE_CONNECT_ANCHOR } from '../files/settings-link.ts'
import { MEMORY_SETTINGS_SECTION, resolveMemorySettings } from '../memory-center/settings-route.ts'
import { OUTSIDE_CHECK_SECTION } from '../outside-check/settings-nav.ts'
import { isMac, isWindows } from '../../lib/platform.ts'
import { BOT_REACTIONS_SECTION } from '../reactions/settings-nav.ts'
import { desktopBridge, SKYBERGA_SECTION } from '../skyberga/desktop-bridge.ts'

import { CHAT_SETTINGS_ENTRY, teamChatKeywords } from './chat-settings-entry.ts'

import type { SettingsNavGroup, SettingsNavItem } from '../../views/settings/settingsNav'

export { BOTS_SECTION }
export const NOTICES_SECTION = 'you.notices'
export const FILES_SECTION = 'you.files'
/** What the person published at mexerica.page (MEP-2210). */
export const PAGES_SECTION = 'you.pages'
export const APPROVALS_SECTION = 'bots.approvals'
export const ENGINES_SECTION = 'ai.engines'
export const CONNECTORS_SECTION = 'connections.connectors'
/** Apps outside Mexerica that read the person's Bots (MEP-1600). */
export const CONNECTED_APPS_SECTION = 'account.connectedApps'
export const HELP_SECTION = 'help.main'
export const APPEARANCE_SECTION = 'device.appearance'
/** Every project of the team, to manage (MEP-1293). */
export const PROJECTS_SECTION = 'workspace.projects'
export const WIKI_SECTION = 'workspace.wiki'

/** Sections that live inside Appearance now, each with the anchor it scrolls to there. */
export const APPEARANCE_PARTS: Readonly<Record<string, string>> = {
  [NOTICES_SECTION]: 'settings-notices',
  [BOT_REACTIONS_SECTION]: 'settings-bot-reactions',
}

/** Resolve older section keys and shortcuts to their current destination. */
export function resolveSection(key: string) {
  const memoryTab = resolveMemorySettings(key)

  if (memoryTab) return { section: MEMORY_SETTINGS_SECTION, memoryTab }
  const botEditor = resolveBotEditor(key)

  if (botEditor) return { section: BOTS_SECTION, botEditor }
  if (key === STORAGE_CONNECT_ANCHOR) return { section: FILES_SECTION, anchor: key }
  const anchor = APPEARANCE_PARTS[key]

  if (key === CHAT_SETTINGS_ENTRY) return { section: 'workspace.general', anchor: key }

  return anchor ? { section: APPEARANCE_SECTION, anchor } : { section: key }
}

export type SettingsOffers = {
  /** The server offers BERGA: its notices and automatic approvals. */
  berga: boolean
  /** The server keeps the Bots' files: their space and where new ones go. */
  files: boolean
  /** The server publishes pages. */
  pages?: boolean
  /** The server has the page that manages projects. */
  projects?: boolean
  wiki?: boolean
  /** The server lets other apps read the person's Bots, or one still does. */
  connectedApps?: boolean
  teamChatSettings?: boolean
  /** The server keeps when the person silenced their notices. */
  silence?: boolean
}

/** The one Settings screen (MEP-494): every section in plain words, in this order. */
const LAYOUT: { title: string; keys: string[] }[] = [
  {
    title: t('You'),
    keys: [
      'account.profile',
      APPEARANCE_SECTION,
      MEMORY_SETTINGS_SECTION,
      'preferences.localSetup',
      FILES_SECTION,
      PAGES_SECTION,
    ],
  },
  {
    title: t('Team'),
    keys: [
      'workspace.general',
      'workspace.members',
      WIKI_SECTION,
      PROJECTS_SECTION,
      'workspace.billing',
      'workspace.skills',
      'workspace.archived',
      'workspace.audit',
    ],
  },
  { title: t('Bots'), keys: [BOTS_SECTION] },
  {
    title: t('AI and voice'),
    keys: ['device.connectAi', 'account.voice', 'account.research', 'account.images'],
  },
  {
    title: t('Computers'),
    keys: ['device.localExec', 'device.deviceApps', SKYBERGA_SECTION, 'workspace.computers'],
  },
  { title: t('Connections'), keys: ['workspace.webhooks'] },
  {
    title: t('Privacy and security'),
    keys: [
      'account.authentication',
      'account.devices',
      CONNECTED_APPS_SECTION,
      'account.vault',
      'device.privacy',
      OUTSIDE_CHECK_SECTION,
      ACTION_APPROVAL_SECTION,
      APPROVALS_SECTION,
    ],
  },
  { title: t('Updates'), keys: ['device.updates'] },
  { title: t('Help'), keys: [HELP_SECTION] },
  { title: t('Server administration'), keys: ['account.management'] },
]

const LABELS: Partial<Record<string, string>> = {
  'account.authentication': t('Security'),
  'device.connectAi': t('AI for Bots'),
  'device.localExec': t('This computer'),
  'workspace.computers': t('Computers & runtimes'),
}

const ICONS: Partial<Record<string, SettingsNavItem['icon']>> = { 'account.authentication': Shield }

/** What the search also finds a section by: the options inside it and where it used to be. */
const KEYWORDS: Partial<Record<string, string[]>> = {
  'account.authentication': [t('Authentication'), t('Passkeys'), t('Recovery codes')],
  'account.profile': [t('Name'), t('Username'), t('Email'), t('Log out'), t('User settings')],
  'device.appearance': [
    t('Theme'),
    t('Language'),
    t('Light'),
    t('Dark'),
    t('Sidebar'),
    t('Shows how many conversations wait for you and how many failed.'),
    t('Document sections'),
    t('Shows a map to jump to any part of a long document.'),
    t('What the Bot changed'),
    t('Shows what the Bot changed in each task.'),
    t('Technical activity'),
    t('Replies as they are written'),
    t("Shows the Bot's reply in your chat with it while it is still being written."),
    t('Tips while you wait'),
    t('Shows a short tip about the app when a reply takes a while.'),
  ],
  'preferences.localSetup': [t('My preferences')],
  [FILES_SECTION]: [
    t('Mexerica storage'),
    t('Where new files go'),
    t('Space used'),
    t('Storage'),
    t('Connect my storage'),
    'Bucket',
    'Cloudflare R2',
    'Amazon S3',
    'Backblaze B2',
    'Bunny',
  ],
  [PAGES_SECTION]: [t('Published on the web'), t('Share'), 'mexerica.page', 'HTML'],
  'workspace.general': [t('Team settings'), t('Team ID'), t('Name')],
  'workspace.members': [t('Team settings')],
  'workspace.billing': [t('Team settings')],
  'workspace.archived': [t('Archive')],
  [WIKI_SECTION]: [t('Wiki'), t('Documents'), t('Published pages')],
  [PROJECTS_SECTION]: [t('Repositories'), 'GitHub', t('New project'), t('Project instructions')],
  [BOTS_SECTION]: [
    t('Global rules'),
    t('Group chats'),
    t('Groups'),
    t('Instructions'),
    BERGA_NAME,
    t('Bot details'),
    t('Access'),
    t('Credentials'),
    t('Auto Mode'),
    'WhatsApp',
  ],
  [CONNECTED_APPS_SECTION]: ['MCP', 'ChatGPT', 'Claude', t('Connect an app'), t('Revoke access')],
  [APPROVALS_SECTION]: [
    t('Always ask first'),
    t('Undo'),
    t('Allow automatically'),
    t('Revoke'),
    t('Bots'),
    BERGA_NAME,
  ],
  [ACTION_APPROVAL_SECTION]: [
    t('Approve automatically'),
    t('Ask first'),
    t('Full Access'),
    t('Auto Mode'),
    t('Bots'),
  ],
  // Engines and Connect your AI became this one screen.
  'device.connectAi': [
    t('Automatic conversation summaries'),
    t('Conversation space limit'),
    t('Mexerica AI'),
    t('Connect your AI'),
    t('Engines'),
    t('AI programs on this computer'),
    'Claude Code',
    'Codex',
    'OpenCode',
  ],
  'account.voice': [t('Audio and video transcription'), t('Live voice')],
  'device.localExec': [
    t('Local exec'),
    'Local exec',
    t('Computer name'),
    t("Bring the conversation's files when moving"),
    t(
      'When you move a conversation without a project to another computer, its files go along (up to 500 files or 200 MB).',
    ),
  ],
  'workspace.computers': [
    t('Computer settings'),
    t('See the screen'),
    t('Open and use apps'),
    t('Use the terminal'),
    t('Workspace folder'),
    t('Prevent Mac auto-sleep'),
    t('Protect against low memory'),
    t('Token usage'),
    t('Tell me when my use is far above my normal'),
    'vCPU',
  ],
  'device.updates': [
    t('Install updates automatically'),
    t('Check for updates'),
    t('Download installer'),
  ],
  [HELP_SECTION]: [
    t('Support|support chat'),
    t('Talk to the people who make Mexerica'),
    t('Keyboard shortcuts'),
    t("What's new"),
    t('About Mexerica'),
    t('Version'),
    t('Privacy policy'),
  ],
}

/** Each word as written and, when it has accents, without them: "preferencias" finds it too. */
function withoutAccents(words: string[]): string[] {
  const plain = words.map((word) => word.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))

  return [...new Set([...words, ...plain].filter(Boolean))]
}

const BERGA_NOTICE_WORDS = [
  t('Focus'),
  t('Quiet hours'),
  t('Daily summary'),
  t('Time zone'),
  t('Sources Berga may read for notices'),
  t('Notice settings'),
  BERGA_NAME,
]

/** The sections only Mexerica has, each shown when there is something behind it. */
function ownItems(offers: SettingsOffers): SettingsNavItem[] {
  return [
    ...(desktopBridge() || (!isMac && !isWindows)
      ? [{ key: SKYBERGA_SECTION, label: 'Skyberga', icon: Accessibility }]
      : []),
    ...(offers.berga || offers.silence
      ? [
          {
            key: NOTICES_SECTION,
            label: t('Notices and focus'),
            icon: Bell,
            keywords: [
              ...(offers.silence ? [t('Do not disturb'), t('Pause alerts')] : []),
              ...(offers.berga ? BERGA_NOTICE_WORDS : []),
            ],
          },
        ]
      : []),
    ...(offers.berga
      ? [{ key: APPROVALS_SECTION, label: t('Automatic approvals'), icon: ShieldCheck }]
      : []),
    ...(offers.files
      ? [{ key: FILES_SECTION, label: t('Files and storage'), icon: FolderOpen }]
      : []),
    ...(offers.pages ? [{ key: PAGES_SECTION, label: t('My pages'), icon: PanelsTopLeft }] : []),
    ...(offers.wiki ? [{ key: WIKI_SECTION, label: t('Team Wiki'), icon: BookOpen }] : []),
    ...(offers.projects ? [{ key: PROJECTS_SECTION, label: t('Projects'), icon: FolderGit2 }] : []),
    ...(offers.connectedApps
      ? [{ key: CONNECTED_APPS_SECTION, label: t('Connected apps'), icon: Plug }]
      : []),
    { key: BOTS_SECTION, label: t('Bot settings'), icon: Bot },
    { key: ACTION_APPROVAL_SECTION, label: t('Action approval'), icon: ListChecks },
    { key: HELP_SECTION, label: t('Help'), icon: LifeBuoy },
  ]
}

/**
 * Every section of the old User and Team settings, plus Mexerica's own, in the one layout.
 * A section the layout does not place still shows, under More, so nothing goes missing.
 */
export function unifiedSettingsGroups(
  base: SettingsNavGroup[],
  offers: SettingsOffers,
): SettingsNavGroup[] {
  const items = new Map<string, SettingsNavItem>()

  for (const item of [...base.flatMap((group) => group.items), ...ownItems(offers)])
    items.set(item.key, item)
  const folded = Object.keys(APPEARANCE_PARTS).flatMap((key) => {
    const item = items.get(key)

    items.delete(key)

    return item ? [item.label, ...(item.keywords ?? []), ...(KEYWORDS[key] ?? [])] : []
  })
  const placed = new Set(LAYOUT.flatMap((group) => group.keys))
  const groups = LAYOUT.map(({ title, keys }) => ({
    title,
    items: keys.flatMap((key) => {
      const item = items.get(key)

      return item
        ? [
            {
              ...item,
              label: LABELS[key] ?? item.label,
              icon: ICONS[key] ?? item.icon,
              keywords: withoutAccents([
                ...(item.keywords ?? []),
                ...(KEYWORDS[key] ?? []),
                ...(key === 'workspace.general' ? teamChatKeywords(offers.teamChatSettings) : []),
                ...(key === APPEARANCE_SECTION ? folded : []),
                title,
                LABELS[key] ? item.label : '',
                LABELS[key] ?? item.label,
              ]),
            },
          ]
        : []
    }),
  }))
  const rest = [...items.values()].filter((item) => !placed.has(item.key))

  return [...groups, { title: t('More'), items: rest }].filter((group) => group.items.length > 0)
}

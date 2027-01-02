// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; Connected apps adds its lines */
import {
  Accessibility,
  Bell,
  Bot,
  BookOpen,
  FolderGit2,
  FolderOpen,
  KeyRound,
  LifeBuoy,
  ListChecks,
  PanelsTopLeft,
  Plug,
  Shield,
  ShieldCheck,
} from 'lucide-react'

import { t } from '../../i18n/index.ts'
import { isMac, isWindows } from '../../lib/platform.ts'
import { ACTION_APPROVAL_SECTION } from '../approval-default/mode.ts'
import { BERGA_NAME } from '../berga/name.ts'
import { BOTS_SECTION, resolveBotEditor } from '../bot-settings/route.ts'
import { STORAGE_CONNECT_ANCHOR } from '../files/settings-link.ts'
import { MEMORY_SETTINGS_SECTION, resolveMemorySettings } from '../memory-center/settings-route.ts'
import { desktopBridge, SKYBERGA_SECTION } from '../skyberga/desktop-bridge.ts'

import { CHAT_SETTINGS_ENTRY, teamChatKeywords } from './chat-settings-entry.ts'
import { SETTINGS_PAGES } from './pages.ts'
import {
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

export { BOTS_SECTION }
export * from './section-keys.ts'

/** Resolve older section keys and shortcuts to their current destination. */
export function resolveSection(key: string) {
  const memoryTab = resolveMemorySettings(key)

  if (memoryTab) return { section: MEMORY_SETTINGS_SECTION, memoryTab }
  const botEditor = resolveBotEditor(key)

  if (botEditor) return { section: BOTS_SECTION, botEditor }
  if (key === STORAGE_CONNECT_ANCHOR) return { section: FILES_SECTION, anchor: key }
  if (key === CHAT_SETTINGS_ENTRY) return { section: 'workspace.general', anchor: key }

  return { section: key }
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

const LABELS: Partial<Record<string, string>> = {
  'account.profile': t('Account'),
  'account.authentication': t('Security'),
  'device.connectAi': t('AI for Bots'),
  'device.localExec': t('This computer'),
  'workspace.computers': t('Computers & runtimes'),
}

const ICONS: Partial<Record<string, SettingsNavItem['icon']>> = { 'account.authentication': Shield }

/** What the search also finds a section by: the options inside it and where it used to be. */
const KEYWORDS: Partial<Record<string, string[]>> = {
  'account.authentication': [t('Authentication'), t('Passkeys'), t('Recovery codes')],
  'account.profile': [
    t('Name|person'),
    t('Username'),
    t('Email'),
    t('Log out'),
    t('User settings'),
  ],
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
    t(
      'Groups Berga’s background activity into one line. Questions, approvals and updates for you always appear.',
    ),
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
    t('Channels'),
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
  [KEYS_SECTION]: [
    t('Your voice keys'),
    t('Credentials for integrations'),
    'API key',
    'OpenAI',
    'Google',
    'Gemini',
    'ElevenLabs',
    'fal.ai',
    'Exa',
    'Firecrawl',
    'OAuth',
    'Recall.ai',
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
    { key: KEYS_SECTION, label: t('Service keys'), icon: KeyRound },
    { key: ACTION_APPROVAL_SECTION, label: t('Action approval'), icon: ListChecks },
    { key: HELP_SECTION, label: t('Help'), icon: LifeBuoy },
  ]
}

/**
 * Every section of the old User and Team settings, plus Mexerica's own, by the page it is on.
 * The search runs on this list; `settingsPageList` turns it into the pages to browse.
 * A section no page places still shows, under More, so nothing goes missing.
 */
export function unifiedSettingsGroups(
  base: SettingsNavGroup[],
  offers: SettingsOffers,
): SettingsNavGroup[] {
  const items = new Map<string, SettingsNavItem>()

  for (const item of [...base.flatMap((group) => group.items), ...ownItems(offers)])
    items.set(item.key, item)
  const layout = SETTINGS_PAGES.map(({ key, title, rows = [], more = [] }) => ({
    page: key,
    title,
    keys: [key, ...rows, ...more],
  }))
  const placed = new Set(layout.flatMap((group) => group.keys))
  const groups = layout.map(({ page, title, keys }) => ({
    page,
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

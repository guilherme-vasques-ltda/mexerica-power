import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Shield } from 'lucide-react'

import { filterSettingsNavGroups, settingsNavGroups } from '../../views/settings/settingsNav.ts'
import { withManagementSettings } from '../admin/settings-nav.ts'
import { ACTION_APPROVAL_SECTION } from '../approval-default/mode.ts'
import { withConnectAiSettings } from '../connect-ai/settings-nav.ts'
import { withDeviceAppsSettings } from '../device-apps/settings-nav.ts'
import { OUTSIDE_CHECK_SECTION, withOutsideCheckSettings } from '../outside-check/settings-nav.ts'
import { BOT_REACTIONS_SECTION, withReactionSettings } from '../reactions/settings-nav.ts'
import { withResearchSettings } from '../research/settings-nav.ts'
import { withImageSettings } from '../images/settings-nav.ts'
import { withVoiceSettings } from '../voice/settings-nav.ts'

import {
  APPEARANCE_SECTION,
  APPROVALS_SECTION,
  BOTS_SECTION,
  WIKI_SECTION,
  CONNECTED_APPS_SECTION,
  CONNECTORS_SECTION,
  ENGINES_SECTION,
  FILES_SECTION,
  HELP_SECTION,
  NOTICES_SECTION,
  PAGES_SECTION,
  KEYS_SECTION,
  PROJECTS_SECTION,
  resolveSection,
  unifiedSettingsGroups,
} from './catalog.ts'
import { CHAT_SETTINGS_ENTRY } from './chat-settings-entry.ts'
import { pageOf, SECTION_HINTS, SETTINGS_PAGES, settingsPageList } from './pages.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'
import type { ReactionCapabilities } from '../reactions/contract'

/** Both old halves of Settings, with every section a server may add. */
function everything(): SettingsNavGroup[] {
  const base = [...settingsNavGroups('user'), ...settingsNavGroups('team')]

  return withManagementSettings(
    withDeviceAppsSettings(
      withConnectAiSettings(
        withReactionSettings(
          withImageSettings(withResearchSettings(withVoiceSettings(base, null, true), true), true),
          {
            botReactionsSetting: true,
          } as ReactionCapabilities,
        ),
      ),
    ),
    true,
  )
}

const ALL_OFFERS = { berga: true, files: true }
const keysOf = (groups: SettingsNavGroup[]) =>
  groups.flatMap((group) => group.items.map((item) => item.key))

test('one Settings list holds every section of User and Team settings, each once', () => {
  const old = keysOf(everything())
  const groups = unifiedSettingsGroups(everything(), ALL_OFFERS)
  const keys = keysOf(groups)

  for (const key of old) assert.ok(keys.includes(key), `${key} is still in Settings`)
  assert.equal(new Set(keys).size, keys.length)
  assert.ok(!groups.some((group) => group.title === 'More'), 'nothing falls outside the layout')
})

test('the sections come in plain words, in the agreed order', () => {
  assert.deepEqual(
    unifiedSettingsGroups(everything(), ALL_OFFERS).map((group) => group.title),
    [
      'Account',
      'Appearance',
      'Notices and focus',
      'Privacy and security',
      'Agents',
      'AI and voice',
      'Keys and passwords',
      'Computers',
      'People',
      'Plan and usage',
      'Help',
      'Advanced',
      'Elsewhere in the app',
    ],
  )
})

test('what is alike sits together: memories with the Bots, keys with the Vault', () => {
  const groups = unifiedSettingsGroups(everything(), ALL_OFFERS)
  const groupOf = (key: string) => groups.find((g) => g.items.some((i) => i.key === key))?.title

  assert.equal(groupOf('workspace.memories'), 'Agents')
  assert.equal(groupOf(BOTS_SECTION), 'Agents')
  for (const term of ['global rules', 'group chats', 'Berga']) {
    assert.ok(keysOf(filterSettingsNavGroups(groups, term)).includes(BOTS_SECTION))
  }
  assert.equal(groupOf('preferences.instructions'), undefined)
  assert.equal(groupOf('workspace.instructions'), undefined)
  assert.equal(groupOf(APPEARANCE_SECTION), 'Appearance')
  assert.equal(groupOf('device.connectAi'), 'AI and voice')
  assert.equal(groupOf('account.voice'), 'AI and voice')
  assert.equal(groupOf('account.research'), 'AI and voice')
  assert.equal(groupOf('account.images'), 'AI and voice')
  assert.equal(groupOf('device.localExec'), 'Computers')
  assert.equal(groupOf('workspace.computers'), 'Computers')
  assert.equal(groupOf(CONNECTORS_SECTION), undefined, 'Connectors open from the sidebar only')
  assert.equal(groupOf('device.updates'), undefined, 'Updates are not a Settings section')
  assert.equal(groupOf('workspace.webhooks'), 'Advanced')
  assert.equal(groupOf('account.vault'), 'Keys and passwords')
  assert.equal(groupOf(APPROVALS_SECTION), 'Agents')
  assert.equal(groupOf(HELP_SECTION), 'Help')
})

test('the hidden order check sits with the Bots, and only when the server offers it', () => {
  const offered = (on: boolean) =>
    unifiedSettingsGroups(withOutsideCheckSettings(everything(), on), ALL_OFFERS)
  const group = offered(true).find((g) => g.items.some((i) => i.key === OUTSIDE_CHECK_SECTION))

  assert.equal(group?.title, 'Agents')
  assert.ok(!keysOf(offered(false)).includes(OUTSIDE_CHECK_SECTION))
})

test("BERGA's sections and Files show only when the server offers them", () => {
  const none = keysOf(unifiedSettingsGroups(everything(), { berga: false, files: false }))

  for (const key of [APPROVALS_SECTION, FILES_SECTION])
    assert.ok(!none.includes(key), `${key} hidden`)
  for (const key of [BOTS_SECTION, 'device.connectAi', HELP_SECTION])
    assert.ok(none.includes(key), `${key} always there`)
})

test('connected apps sit with privacy, and only when the server offers them', () => {
  const groups = unifiedSettingsGroups(everything(), { ...ALL_OFFERS, connectedApps: true })
  const group = groups.find((g) => g.items.some((i) => i.key === CONNECTED_APPS_SECTION))

  assert.equal(group?.title, 'Privacy and security')
  assert.ok(
    !keysOf(unifiedSettingsGroups(everything(), ALL_OFFERS)).includes(CONNECTED_APPS_SECTION),
  )
})

test('the search finds a section by an option inside it and by its old place', () => {
  const groups = unifiedSettingsGroups(everything(), ALL_OFFERS)
  const found = (query: string) => keysOf(filterSettingsNavGroups(groups, query))

  assert.ok(found('my preferences').includes('workspace.memories'))
  assert.ok(found('local exec').includes('device.localExec'))
  assert.ok(found('terminal').includes('workspace.computers'))
  assert.ok(found('quiet hours').includes(NOTICES_SECTION))
  assert.ok(found('emoji').includes(BOT_REACTIONS_SECTION))
  assert.ok(found('what the agent changed').includes(APPEARANCE_SECTION))
  assert.ok(found('claude code').includes('device.connectAi'))
  assert.ok(found('engines').includes('device.connectAi'))
  assert.ok(found('connect your ai').includes('device.connectAi'))
  assert.ok(found('keyboard').includes(HELP_SECTION))
  assert.ok(found('files when moving').includes('device.localExec'))
  assert.ok(!found('files when moving').includes(APPEARANCE_SECTION))
  assert.deepEqual(found('privacy and security'), [
    'account.authentication',
    'account.devices',
    'device.privacy',
  ])
  assert.ok(found('fal.ai').includes(KEYS_SECTION))
})

test('legacy memory and instruction targets resolve to the same settings page', () => {
  for (const [key, memoryTab] of [
    ['workspace.memories', 'personal'],
    ['preferences.instructions', 'personal-instructions'],
    ['workspace.instructions', 'team-instructions'],
    ['workspace.memories#team', 'team'],
    ['workspace.memories#reviews', 'reviews'],
    ['workspace.memories#constructor', 'personal'],
  ]) {
    assert.deepEqual(resolveSection(key), { section: 'workspace.memories', memoryTab })
  }
})

test('settings search finds the relevant memory destination without reading personal content', () => {
  const groups = unifiedSettingsGroups(everything(), ALL_OFFERS)

  for (const [query, tab] of [
    ['memories', 'personal'],
    ['personal information', 'personal'],
    ['personal instructions', 'personal-instructions'],
    ['instructions', 'team-instructions'],
    ['team instructions', 'team-instructions'],
    ['my preferences', 'personal-instructions'],
    ['reviews', 'reviews'],
    ['team shared', 'team'],
  ]) {
    const matches = filterSettingsNavGroups(groups, query)
      .flatMap((group) => group.items)
      .filter(({ key }) => key === 'workspace.memories')

    assert.equal(matches.length, 1, query)
    assert.equal(resolveSection(matches[0].searchTarget ?? matches[0].key).memoryTab, tab, query)
  }
})

test('a word typed without its accents finds the accented one', () => {
  const groups: SettingsNavGroup[] = [
    { title: 'Grupo', items: [{ key: 'device.appearance', label: 'Aparência', icon: () => null }] },
  ] as unknown as SettingsNavGroup[]
  const unified = unifiedSettingsGroups(groups, { berga: false, files: false })

  assert.ok(keysOf(filterSettingsNavGroups(unified, 'aparencia')).includes('device.appearance'))
})

test('the chat shortcut and search point to General without adding another settings page', () => {
  const groups = unifiedSettingsGroups(everything(), { ...ALL_OFFERS, teamChatSettings: true })

  assert.deepEqual(resolveSection(CHAT_SETTINGS_ENTRY), {
    section: 'workspace.general',
    anchor: CHAT_SETTINGS_ENTRY,
  })
  assert.ok(!keysOf(groups).includes(CHAT_SETTINGS_ENTRY))
  for (const query of ['link previews in chat', 'maps in chat', 'visuals in answers']) {
    assert.deepEqual(keysOf(filterSettingsNavGroups(groups, query)), ['workspace.general'])
    assert.deepEqual(
      filterSettingsNavGroups(unifiedSettingsGroups(everything(), ALL_OFFERS), query),
      [],
    )
  }
})

test('a search for Do not disturb finds Notices when the server keeps it, even without Berga', () => {
  const words = (silence: boolean) =>
    unifiedSettingsGroups(everything(), { berga: false, files: false, silence })
      .flatMap((group) => group.items)
      .find((item) => item.key === NOTICES_SECTION)?.keywords ?? []

  assert.ok(words(true).includes('Do not disturb'))
  assert.ok(!words(true).includes('Daily summary'))
  assert.deepEqual(words(false), [])
})

test('Connect your AI and Engines are one screen, AI for Bots', () => {
  const groups = unifiedSettingsGroups(everything(), ALL_OFFERS)
  const items = groups.flatMap((group) => group.items)

  assert.equal(items.find((item) => item.key === 'device.connectAi')?.label, 'AI for Agents')
  assert.ok(!items.some((item) => item.key === ENGINES_SECTION))
})

test('Authentication is now Security, with a shield, and the old words still find it', () => {
  const groups = unifiedSettingsGroups(everything(), ALL_OFFERS)
  const item = groups
    .flatMap((group) => group.items)
    .find((i) => i.key === 'account.authentication')

  assert.equal(item?.label, 'Security')
  assert.equal(item?.icon, Shield)
  for (const query of ['security', 'authentication', 'passkeys', 'recovery codes', 'two-factor'])
    assert.ok(
      keysOf(filterSettingsNavGroups(groups, query)).includes('account.authentication'),
      query,
    )
})

test('Projects is found by the search only where the server has the management page', () => {
  const keys = (projects: boolean) =>
    unifiedSettingsGroups(everything(), { berga: false, files: false, projects })
      .find((group) => group.title === 'Elsewhere in the app')
      ?.items.map((item) => item.key) ?? []

  assert.equal(keys(false).includes(PROJECTS_SECTION), false)
  assert.equal(keys(true).includes(PROJECTS_SECTION), true)
  const found = filterSettingsNavGroups(
    unifiedSettingsGroups(everything(), { berga: false, files: false, projects: true }),
    'reposit',
  ).flatMap((group) => group.items.map((item) => item.key))

  assert.equal(found.includes(PROJECTS_SECTION), true)
})

test('both approvals sit with the Bots, with the same routes, search, and availability', () => {
  for (const berga of [false, true]) {
    const groups = unifiedSettingsGroups(everything(), { berga, files: false })
    const found = (text: string) => keysOf(filterSettingsNavGroups(groups, text))

    assert.deepEqual(
      groups.find((group) => group.title === 'Agents')?.items.map(({ key }) => key),
      [
        ACTION_APPROVAL_SECTION,
        BOTS_SECTION,
        'workspace.memories',
        BOT_REACTIONS_SECTION,
        ...(berga ? [APPROVALS_SECTION] : []),
      ],
    )
    for (const query of ['Ask first', 'Approve automatically', 'Action approval', 'Agents'])
      assert.ok(found(query).includes(ACTION_APPROVAL_SECTION), query)
    for (const query of ['Automatic approvals', 'Revoke', 'Agents'])
      assert.equal(found(query).includes(APPROVALS_SECTION), berga, query)
  }
  assert.deepEqual(resolveSection('bots.actionApproval'), { section: ACTION_APPROVAL_SECTION })
  assert.deepEqual(resolveSection('bots.approvals'), { section: APPROVALS_SECTION })
})

test('the Team Wiki is not a setting: only the search finds it', () => {
  const groups = unifiedSettingsGroups(everything(), { ...ALL_OFFERS, wiki: true })

  assert.ok(!keysOf(unifiedSettingsGroups(everything(), ALL_OFFERS)).includes(WIKI_SECTION))
  assert.ok(!keysOf(settingsPageList(groups, { full: true, section: '' })).includes(WIKI_SECTION))
  assert.ok(keysOf(filterSettingsNavGroups(groups, 'published pages')).includes(WIKI_SECTION))
  assert.ok(!keysOf(groups).includes('bots.instructions'))
})

test('My pages is found only on a server that publishes pages, and search finds it', () => {
  const groups = (pages: boolean) =>
    unifiedSettingsGroups(everything(), { berga: false, files: false, pages })
  const elsewhere = groups(true).find((group) => group.title === 'Elsewhere in the app')

  assert.ok(!keysOf(groups(false)).includes(PAGES_SECTION))
  assert.ok(elsewhere?.items.some((item) => item.key === PAGES_SECTION))
  assert.ok(keysOf(filterSettingsNavGroups(groups(true), 'mexerica.page')).includes(PAGES_SECTION))
})

test('the Simple list has eleven pages, and the Complete one only adds Advanced', () => {
  const groups = unifiedSettingsGroups(everything(), ALL_OFFERS)
  const pages = (full: boolean, section = 'account.profile') =>
    keysOf(settingsPageList(groups, { full, section }))

  assert.equal(pages(false).length, 11)
  assert.deepEqual(
    pages(true).filter((key) => key !== 'page.advanced'),
    pages(false),
  )
  assert.ok(pages(true).includes('page.advanced'))
  assert.ok(pages(false, 'workspace.webhooks').includes('page.advanced'), 'the page in view shows')
})

test("what is the person's stays apart from what is the team's, under the name of the team", () => {
  const list = settingsPageList(unifiedSettingsGroups(everything(), ALL_OFFERS), {
    full: false,
    section: '',
    teamName: 'Example',
  })
  const under = (title: string) =>
    list.find((group) => group.title === title)?.items.map((item) => item.label)

  assert.deepEqual(under('Team: Example'), ['People', 'Plan and usage'])
  assert.ok(under('You')?.includes('Privacy and security'))
  assert.ok(under('Your Agents')?.includes('Computers'))
})

test('a page shows only when this server offers something on it', () => {
  const groups = unifiedSettingsGroups(everything(), { berga: false, files: false })

  assert.ok(
    !keysOf(settingsPageList(groups, { full: true, section: '' })).includes(NOTICES_SECTION),
  )
})

test('each section is on one page, and each row says what it is for', () => {
  const rows = SETTINGS_PAGES.filter((page) => !page.searchOnly).flatMap((page) => [
    ...(page.rows ?? []),
    ...(page.more ?? []),
  ])

  assert.equal(new Set(rows).size, rows.length)
  for (const key of rows) assert.ok(SECTION_HINTS[key], key)
  assert.equal(pageOf('account.voice')?.key, 'page.ai')
  assert.equal(pageOf(KEYS_SECTION)?.key, KEYS_SECTION)
})

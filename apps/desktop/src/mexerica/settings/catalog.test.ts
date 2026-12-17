import assert from 'node:assert/strict'
import { test } from 'node:test'

import { filterSettingsNavGroups, settingsNavGroups } from '../../views/settings/settingsNav.ts'
import { withManagementSettings } from '../admin/settings-nav.ts'
import { withConnectAiSettings } from '../connect-ai/settings-nav.ts'
import { withDeviceAppsSettings } from '../device-apps/settings-nav.ts'
import { withReactionSettings } from '../reactions/settings-nav.ts'
import { withVoiceSettings } from '../voice/settings-nav.ts'

import {
  APPROVALS_SECTION,
  BOTS_SECTION,
  CONNECTORS_SECTION,
  ENGINES_SECTION,
  FILES_SECTION,
  HELP_SECTION,
  NOTICES_SECTION,
  unifiedSettingsGroups,
} from './catalog.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'
import type { ReactionCapabilities } from '../reactions/contract'

/** Both old halves of Settings, with every section a server may add. */
function everything(): SettingsNavGroup[] {
  const base = [...settingsNavGroups('user'), ...settingsNavGroups('team')]

  return withManagementSettings(
    withDeviceAppsSettings(
      withConnectAiSettings(
        withReactionSettings(withVoiceSettings(base, null, true), {
          botReactionsSetting: true,
        } as ReactionCapabilities),
      ),
      true,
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
      'You',
      'Team',
      'Bots',
      'AI and voice',
      'Computers',
      'Connections',
      'Privacy and security',
      'Updates',
      'Help',
      'Server administration',
    ],
  )
})

test('what moved: preferences into You, AI for Bots with voice, the computers together', () => {
  const groups = unifiedSettingsGroups(everything(), ALL_OFFERS)
  const groupOf = (key: string) => groups.find((g) => g.items.some((i) => i.key === key))?.title

  assert.equal(groupOf('preferences.instructions'), 'You')
  assert.equal(groupOf(NOTICES_SECTION), 'You')
  assert.equal(groupOf('device.connectAi'), 'AI and voice')
  assert.equal(groupOf('account.voice'), 'AI and voice')
  assert.equal(groupOf('device.localExec'), 'Computers')
  assert.equal(groupOf('workspace.computers'), 'Computers')
  assert.equal(groupOf(CONNECTORS_SECTION), 'Connections')
  assert.equal(groupOf('account.vault'), 'Privacy and security')
  assert.equal(groupOf(APPROVALS_SECTION), 'Bots')
  assert.equal(groupOf(HELP_SECTION), 'Help')
})

test("BERGA's sections and Files show only when the server offers them", () => {
  const none = keysOf(unifiedSettingsGroups(everything(), { berga: false, files: false }))

  for (const key of [NOTICES_SECTION, APPROVALS_SECTION, FILES_SECTION])
    assert.ok(!none.includes(key), `${key} hidden`)
  for (const key of [BOTS_SECTION, 'device.connectAi', CONNECTORS_SECTION, HELP_SECTION])
    assert.ok(none.includes(key), `${key} always there`)
})

test('the search finds a section by an option inside it and by its old place', () => {
  const groups = unifiedSettingsGroups(everything(), ALL_OFFERS)
  const found = (query: string) => keysOf(filterSettingsNavGroups(groups, query))

  assert.ok(found('my preferences').includes('preferences.instructions'))
  assert.ok(found('local exec').includes('device.localExec'))
  assert.ok(found('terminal').includes('workspace.computers'))
  assert.ok(found('quiet hours').includes(NOTICES_SECTION))
  assert.ok(found('claude code').includes('device.connectAi'))
  assert.ok(found('engines').includes('device.connectAi'))
  assert.ok(found('connect your ai').includes('device.connectAi'))
  assert.ok(found('keyboard').includes(HELP_SECTION))
  assert.deepEqual(found('privacy and security'), [
    'account.authentication',
    'account.devices',
    'account.vault',
    'device.privacy',
  ])
})

test('a word typed without its accents finds the accented one', () => {
  const groups: SettingsNavGroup[] = [
    { title: 'Grupo', items: [{ key: 'device.appearance', label: 'Aparência', icon: () => null }] },
  ] as unknown as SettingsNavGroup[]
  const unified = unifiedSettingsGroups(groups, { berga: false, files: false })

  assert.ok(keysOf(filterSettingsNavGroups(unified, 'aparencia')).includes('device.appearance'))
})

test('Connect your AI and Engines are one screen, AI for Bots', () => {
  const groups = unifiedSettingsGroups(everything(), ALL_OFFERS)
  const items = groups.flatMap((group) => group.items)

  assert.equal(items.find((item) => item.key === 'device.connectAi')?.label, 'AI for Bots')
  assert.ok(!items.some((item) => item.key === ENGINES_SECTION))
})

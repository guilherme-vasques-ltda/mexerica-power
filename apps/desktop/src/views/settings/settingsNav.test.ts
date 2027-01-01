import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withRenamedPage } from '../../app/workspacePersistence.ts'
import { emptyNavigation, navigationFromAppPath } from '../../lib/appRoutes.ts'

import {
  filterSettingsNavGroups,
  settingsLinkTarget,
  settingsNavGroups,
  settingsSectionForPage,
} from './settingsNav.ts'

const team = { kind: 'team', teamId: 'aaaaaaaaaaaaaaaaaaaaaaaa' } as const

test('Computers, Skills and Memories open their Team Settings sections', () => {
  const keys = new Set(
    settingsNavGroups('team').flatMap((group) => group.items.map((item) => item.key)),
  )

  for (const [page, section] of [
    ['team.agents', 'workspace.computers'],
    ['team.agent-skills', 'workspace.skills'],
    ['team.agent-memories', 'workspace.memories'],
  ]) {
    assert.equal(settingsSectionForPage(page), section)
    assert.ok(keys.has(section))
  }
  assert.equal(settingsSectionForPage('team.inbox'), undefined)
})

test('a tab saved on a page that moved into Settings reopens as Inbox', () => {
  assert.equal(withRenamedPage(emptyNavigation(team, 'team.triggers')).active, 'team.inbox')
  assert.equal(withRenamedPage(emptyNavigation(team, 'team.plans')).active, 'team.plans')
})

test("a Settings link opens the link's team, not the one on screen", () => {
  const teamB = 'bbbbbbbbbbbbbbbbbbbbbbbb'
  const link = emptyNavigation({ kind: 'team', teamId: teamB }, 'team.agent-skills', {
    filter: 'deploy',
  })

  assert.deepEqual(settingsLinkTarget(link, [team.teamId, teamB]), {
    section: 'workspace.skills',
    filter: 'deploy',
    teamId: teamB,
  })
  // A team the viewer is not in opens nothing rather than the current team's Settings.
  assert.equal(settingsLinkTarget(link, [team.teamId]), null)
  assert.equal(settingsLinkTarget(emptyNavigation(team, 'team.plans'), [team.teamId]), undefined)
})

test("a team's billing link opens its Billing settings", () => {
  const link = navigationFromAppPath(`/teams/${team.teamId}/settings/billing`)

  assert.ok(link)
  assert.deepEqual(settingsLinkTarget(link, [team.teamId]), {
    section: 'workspace.billing',
    filter: undefined,
    teamId: team.teamId,
  })
})

test('searching for what the Privacy switch turns off finds Privacy', () => {
  const groups = settingsNavGroups('user')
  const keys = (query: string) =>
    filterSettingsNavGroups(groups, query).flatMap((group) => group.items.map((item) => item.key))

  for (const query of ['privacy', 'Usage data', 'crash', 'analytics', 'Telemetry']) {
    assert.deepEqual(keys(query), ['device.privacy'], query)
  }
  assert.deepEqual(keys('two-factor'), ['account.authentication'])
  assert.deepEqual(keys('apple'), ['account.authentication'])
  assert.deepEqual(keys('no such setting'), [])
})

test('finds Signed-in devices by incomplete keywords in reverse order', () => {
  const found = filterSettingsNavGroups(settingsNavGroups('user'), 'dev sign')

  assert.equal(found[0]?.items[0]?.key, 'account.devices')
})

test('unordered fragments must start separate words in the same search phrase', () => {
  const groups = settingsNavGroups('user')
  const keys = (query: string) =>
    filterSettingsNavGroups(groups, query).flatMap((group) => group.items.map((item) => item.key))

  assert.deepEqual(keys('dev vice'), [])
  assert.deepEqual(keys('dev devi'), [])
  assert.deepEqual(keys('factor two'), ['account.authentication'])
})

test('finds separate words in a label written without spaces', () => {
  const icon = settingsNavGroups('user')[0].items[0].icon
  const groups = [{ title: '帐户', items: [{ key: 'devices', label: '已登录的设备', icon }] }]

  assert.equal(filterSettingsNavGroups(groups, '设 登录')[0]?.items[0]?.key, 'devices')
})

test('finds incomplete words in any order while tolerating missing accents and extra spaces', () => {
  const icon = settingsNavGroups('user')[0].items[0].icon
  const groups = [
    {
      title: 'Você',
      items: [
        {
          key: 'device.appearance',
          label: 'Aparência',
          icon,
          keywords: ['Horário de silêncio'],
        },
      ],
    },
  ]

  for (const query of ['horario silencio', '  SILÊN   HORÁ  ', 'silencio horário']) {
    assert.equal(filterSettingsNavGroups(groups, query)[0]?.items[0]?.key, 'device.appearance')
  }
  assert.deepEqual(filterSettingsNavGroups(groups, 'horário semanal'), [])
  assert.strictEqual(filterSettingsNavGroups(groups, '  '), groups)
})

test('ranks closer matches first and opens the matching destination', () => {
  const icon = settingsNavGroups('user')[0].items[0].icon
  const groups = [
    {
      title: 'Você',
      items: [{ key: 'first', label: 'Dark computer display', icon }],
    },
    {
      title: 'Equipe',
      items: [
        {
          key: 'memory',
          label: 'Memories and instructions',
          icon,
          searchTargets: [
            { key: 'shared', keywords: ['Team memory display'] },
            { key: 'personal', keywords: ['Display memory settings'] },
            { key: 'rules', keywords: ['Memories and instructions rules'] },
          ],
        },
        { key: 'second', label: 'Display', icon },
      ],
    },
  ]
  const display = filterSettingsNavGroups(groups, 'display')
  const memory = filterSettingsNavGroups(groups, 'display memory')
  const reversed = filterSettingsNavGroups(groups, 'settings disp')
  const exactLabel = filterSettingsNavGroups(groups, 'Memories and instructions')

  assert.deepEqual(
    display[0].items.map(({ key }) => key),
    ['second', 'memory'],
  )
  assert.equal(memory[0]?.items[0]?.searchTarget, 'personal')
  assert.equal(reversed[0]?.items[0]?.searchTarget, 'personal')
  assert.equal(exactLabel[0]?.items[0]?.key, 'memory')
  assert.equal(exactLabel[0]?.items[0]?.searchTarget, undefined)
  assert.deepEqual(filterSettingsNavGroups(groups, 'team personal'), [])
})

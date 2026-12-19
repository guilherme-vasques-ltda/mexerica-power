import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  adminPath,
  parseAccounts,
  parseAudit,
  parseFinops,
  parsePerson,
  parseSummary,
  parseUsage,
  parseXBot,
  X_BOT_START_PATH,
  xBotStartUrl,
} from './contract.ts'
import { parseMetering } from './metering-contract.ts'
import { MANAGEMENT_SECTION, withManagementSettings } from './settings-nav.ts'
import { serviceLabel, unitsLabel } from './metering-text.ts'
import {
  accountCountry,
  ADMIN_TEXT_ES,
  ADMIN_TEXT_KEYS,
  ADMIN_TEXT_PT_BR,
  adminText,
  signInLabel,
} from './text.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav.ts'

const ID = '6b140ad20bb2753991bd2a6e'

test('each read goes to one fixed admin route, and odd input never leaves the app', () => {
  assert.equal(adminPath({ kind: 'session' }), '/admin/session')
  assert.equal(adminPath({ kind: 'summary' }), '/admin/mexerica/summary')
  assert.equal(adminPath({ kind: 'usage' }), '/admin/mexerica/usage')
  assert.equal(
    adminPath({ kind: 'usage', month: '2026-12' }),
    '/admin/mexerica/usage?month=2026-12',
  )
  assert.equal(adminPath({ kind: 'finops', range: '7d' }), '/admin/finops/summary?range=7d')
  assert.equal(adminPath({ kind: 'audit', before: ID }), `/admin/mexerica/audit?before=${ID}`)
  assert.equal(adminPath({ kind: 'person', userId: ID }), `/admin/directory/users/${ID}`)
  assert.throws(() => adminPath({ kind: 'usage', month: '2026-13' }))
  assert.throws(() => adminPath({ kind: 'usage', month: '2026-12&x=1' }))
  assert.throws(() => adminPath({ kind: 'finops', range: 'all' as '7d' }))
  assert.throws(() => adminPath({ kind: 'person', userId: '../agent/conversations/x' }))
  assert.throws(() => adminPath({ kind: 'audit', before: 'x' }))
  assert.throws(() => adminPath({ kind: 'conversation' } as never))
})

test('the accounts list is read from one fixed route, with only its own fixed parameters', () => {
  assert.equal(adminPath({ kind: 'accounts' }), '/admin/mexerica/accounts')
  assert.equal(
    adminPath({
      kind: 'accounts',
      q: ' ana@example.com ',
      sort: 'lastUse',
      order: 'asc',
      cursor: '50',
    }),
    '/admin/mexerica/accounts?q=ana%40example.com&sort=lastUse&order=asc&cursor=50',
  )
  assert.equal(adminPath({ kind: 'accounts', q: '   ' }), '/admin/mexerica/accounts')
  assert.throws(() => adminPath({ kind: 'accounts', sort: 'password' as 'email' }))
  assert.throws(() => adminPath({ kind: 'accounts', order: 'up' as 'asc' }))
  assert.throws(() => adminPath({ kind: 'accounts', cursor: '1&x=2' }))
})

test('an accounts answer reads field by field; a value of the wrong kind never reaches the screen', () => {
  const page = parseAccounts({
    accounts: [
      {
        id: ID,
        email: 'ana@example.com',
        name: 'Ana',
        createdAt: '2026-12-01T10:00:00.000Z',
        signInMethods: ['google', 'email', 'carrier-pigeon'],
        teams: [{ id: 'team-1', name: 'Acme' }, 'junk'],
        lastUseAt: '2026-12-10T10:00:00.000Z',
        signupCountry: 'BR',
        lastCountry: '<script>',
        secret: 'must-never-be-read',
      },
      { email: 'no-id@example.com' },
    ],
    total: 14,
    nextCursor: '50',
  })

  assert.equal(page.accounts.length, 1)
  assert.deepEqual(page.accounts[0], {
    id: ID,
    email: 'ana@example.com',
    name: 'Ana',
    createdAt: '2026-12-01T10:00:00.000Z',
    signInMethods: ['google', 'email'],
    teams: [
      { id: 'team-1', name: 'Acme' },
      { id: '', name: '' },
    ],
    lastUseAt: '2026-12-10T10:00:00.000Z',
    signupCountry: 'BR',
    lastCountry: null,
  })
  assert.equal(page.total, 14)
  assert.equal(page.nextCursor, '50')
  assert.deepEqual(parseAccounts(null), { accounts: [], total: 0, nextCursor: null })
})

test('a country shows by name in the app language and an unknown one shows a dash', () => {
  assert.equal(accountCountry(null), '—')
  assert.equal(accountCountry('BR', 'pt-BR'), 'Brasil (BR)')
  assert.equal(accountCountry('BR', 'es'), 'Brasil (BR)')
  assert.equal(accountCountry('BR', 'en'), 'Brazil (BR)')
  assert.equal(signInLabel('apple', 'pt-BR'), 'Apple')
  assert.equal(signInLabel('oidc', 'es'), 'Acceso de la empresa')
})

// What the server of this version answers (apps/backend/src/mexerica/admin).
const SERVER_USAGE = {
  month: '2026-12',
  months: ['2026-12', '2026-11'],
  timezone: 'UTC',
  ai: {
    requests: 3,
    failed: 1,
    promptTokens: 30,
    completionTokens: 15,
    costUsd: 0.85,
    people: 2,
    byPlan: [{ plan: 'none', requests: 3, costUsd: 0.85 }],
  },
  transcription: { minutes: 34, chars: 1000, people: 2 },
  topPeople: [
    {
      userId: ID,
      teamName: 'Acme',
      aiRequests: 2,
      aiTokens: 30,
      aiCostUsd: 0.75,
      transcriptionMinutes: 4,
      translationChars: 0,
    },
  ],
}

test('reads what the server of this version answers', () => {
  assert.deepEqual(parseUsage(SERVER_USAGE), {
    month: '2026-12',
    months: ['2026-12', '2026-11'],
    ai: SERVER_USAGE.ai,
    transcription: SERVER_USAGE.transcription,
    topPeople: SERVER_USAGE.topPeople,
  })
  assert.deepEqual(
    parseSummary({
      generatedAt: '2026-12-07T00:00:00.000Z',
      timezone: 'UTC',
      people: { day: 1, week: 2, month: 3 },
      bots: { total: 4, public: 1, active7d: 2, active30d: 3, created30d: 1 },
    }),
    {
      people: { day: 1, week: 2, month: 3 },
      bots: { total: 4, public: 1, active7d: 2, active30d: 3, created30d: 1 },
    },
  )
  assert.deepEqual(
    parseAudit({
      entries: [
        {
          id: ID,
          at: '2026-12-07T00:00:00.000Z',
          adminUserId: 'a',
          method: 'GET',
          path: '/admin/overview',
          status: 200,
        },
      ],
    }),
    [
      {
        id: ID,
        at: '2026-12-07T00:00:00.000Z',
        adminUserId: 'a',
        method: 'GET',
        path: '/admin/overview',
        status: 200,
      },
    ],
  )
})

test('a server one version apart, or a strange answer, reads as zeros and empty lists', () => {
  const usage = parseUsage({ month: '2026-12', ai: { requests: 'x', byPlan: [{}] }, extra: true })

  assert.equal(usage.ai.requests, 0)
  assert.deepEqual(usage.ai.byPlan, [{ plan: 'none', requests: 0, costUsd: 0 }])
  assert.deepEqual(usage.topPeople, [])
  assert.deepEqual(usage.months, [])
  assert.deepEqual(parseSummary(null).people, { day: 0, week: 0, month: 0 })
  assert.deepEqual(parseAudit({ entries: [{ path: '/x' }] }), [])
})

test('the model costs keep totals and team names, never the people the server lists', () => {
  const finops = parseFinops({
    totals: { costUsd: 2, totalTokens: 10, hasUnpricedModel: true },
    providers: [{ provider: 'anthropic', costUsd: 2, totalTokens: 10, modelIds: ['m'] }],
    teams: [
      {
        teamId: 't',
        name: 'Acme',
        costUsd: 2,
        totalTokens: 10,
        userCount: 1,
        users: [{ email: 'x@y.z' }],
      },
    ],
  })

  assert.equal(finops.totals.hasUnpricedModel, true)
  assert.doesNotMatch(JSON.stringify(finops), /@/)
})

test('a person record keeps only what the panel shows', () => {
  const person = parsePerson({
    user: {
      id: ID,
      name: 'Ana',
      email: 'ana@example.com',
      createdAt: '2026-01-01',
      avatarURL: 'u',
    },
    teams: [{ id: 't', name: 'Acme', contactEmails: ['billing@example.com'] }],
  })

  assert.deepEqual(person, {
    id: ID,
    name: 'Ana',
    email: 'ana@example.com',
    createdAt: '2026-01-01',
    teams: [{ id: 't', name: 'Acme' }],
  })
})

test('Management shows in Account only for a server admin', () => {
  const groups: SettingsNavGroup[] = [
    {
      title: 'Account',
      items: [{ key: 'account.profile', label: 'Profile', icon: (() => null) as never }],
    },
    { title: 'This computer', items: [] },
  ]

  assert.equal(withManagementSettings(groups, false), groups)
  const shown = withManagementSettings(groups, true)

  assert.deepEqual(
    shown[0]!.items.map((item) => item.key),
    ['account.profile', MANAGEMENT_SECTION],
  )
  assert.deepEqual(shown[1]!.items, [])
})

test('every panel word exists in Portuguese and English', () => {
  for (const key of ADMIN_TEXT_KEYS) {
    assert.ok(ADMIN_TEXT_PT_BR[key].trim(), key)
    assert.ok(ADMIN_TEXT_ES[key].trim(), key)
    assert.ok(adminText(key, 'en').trim(), key)
  }
  assert.equal(adminText('nav', 'pt-BR'), 'Gestão')
  assert.equal(adminText('nav', 'es'), 'Gestión')
  assert.equal(adminText('tabAccounts', 'es'), 'Registros')
  assert.equal(adminText('nav', 'fr'), 'Management')
})

test('the usage record reads from its own admin route, by month', () => {
  assert.equal(adminPath({ kind: 'metering' }), '/admin/mexerica/metering')
  assert.equal(
    adminPath({ kind: 'metering', month: '2026-12' }),
    '/admin/mexerica/metering?month=2026-12',
  )
  assert.throws(() => adminPath({ kind: 'metering', month: '2026-12&x=1' }))
})

test('the usage record reads what the server answers, and zeros from an odd answer', () => {
  const report = parseMetering({
    month: '2026-12',
    months: ['2026-12', 'bad'],
    totals: { events: 3, costUsd: 0.5, ownKeyEvents: 1 },
    services: [
      {
        service: 'transcription',
        keySource: 'ours',
        events: 2,
        failed: 1,
        people: 2,
        units: { seconds: 90, odd: 'x' },
        costUsd: 0.5,
        unpriced: 0,
      },
      { service: 'voice-live', keySource: 'own', events: 1 },
      { keySource: 'ours' },
    ],
    days: [{ day: '2026-12-01', events: 3, costUsd: 0.5 }],
    payers: [{ id: ID, events: 3, costUsd: 0.5 }, { events: 1 }],
    teams: [{ id: ID, name: 'Equipe', events: 3, costUsd: 0.5 }],
    bots: 'x',
  })

  assert.deepEqual(report.months, ['2026-12'])
  assert.deepEqual(report.totals, { events: 3, costUsd: 0.5, ownKeyEvents: 1 })
  assert.equal(report.services.length, 2)
  assert.deepEqual(report.services[0]?.units, { seconds: 90, odd: 0 })
  assert.equal(report.services[1]?.keySource, 'own')
  assert.equal(report.services[1]?.costUsd, 0)
  assert.deepEqual(report.payers, [{ id: ID, name: null, events: 3, costUsd: 0.5 }])
  assert.equal(report.teams[0]?.name, 'Equipe')
  assert.deepEqual(report.bots, [])
  assert.deepEqual(parseMetering(null).services, [])
})

test('services and units read in words, and a new service shows as sent', () => {
  assert.equal(serviceLabel('voice-live'), adminText('serviceVoiceLive'))
  assert.equal(serviceLabel('future-service'), 'future-service')
  assert.ok(unitsLabel({ seconds: 90 }).includes('1.5'))
})

test('the X bot state reads the server answer, and an old field set reads as not connected', () => {
  assert.equal(adminPath({ kind: 'xBot' }), '/admin/mexerica/x-bot')
  assert.deepEqual(parseXBot({ configured: true, status: 'connected', username: 'mexericabot' }), {
    configured: true,
    status: 'connected',
    username: 'mexericabot',
  })
  assert.deepEqual(parseXBot(null), { configured: false, status: 'not_connected', username: '' })
})

test("the app opens only the server's own one-time bot link", () => {
  const api = 'https://api.mexerica.app'
  const good = `${api}${X_BOT_START_PATH}?ticket=abc`

  assert.equal(X_BOT_START_PATH, '/mexerica/x-bot/connect/start')
  assert.equal(xBotStartUrl(api, { startUrl: good }), good)
  for (const startUrl of [
    `https://evil.example${X_BOT_START_PATH}?ticket=abc`,
    `${api}/mexerica/x-bot/link/start?ticket=abc`,
    `${api}${X_BOT_START_PATH}`,
    `http://api.mexerica.app${X_BOT_START_PATH}?ticket=abc`,
    'ftp://api.mexerica.app/mexerica/x-bot/connect/start?ticket=abc',
    '',
  ])
    assert.equal(xBotStartUrl(api, { startUrl }), null, startUrl)
  assert.equal(
    xBotStartUrl('http://localhost:3000', {
      startUrl: `http://localhost:3000${X_BOT_START_PATH}?ticket=t`,
    }),
    `http://localhost:3000${X_BOT_START_PATH}?ticket=t`,
  )
})

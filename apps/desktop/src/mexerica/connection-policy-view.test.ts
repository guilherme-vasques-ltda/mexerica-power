import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  accountLabel,
  groupByService,
  groupLevels,
  levelOf,
  levelsOf,
  matchesFilter,
  matchesQuery,
  sharedLevel,
  writeFor,
} from './connection-policy-view.ts'

import type { ConnectionPolicyEntry } from './connection-policy-contract.ts'

function entry(over: Partial<ConnectionPolicyEntry> = {}): ConnectionPolicyEntry {
  return {
    connection: 'catalog:1',
    source: 'composio',
    service: 'notion',
    name: 'Notion 1',
    account: 'ana@example.test',
    reach: 'dispatch',
    applicableEffects: ['read', 'create', 'edit', 'delete'],
    policy: { mode: 'unset', effects: [], revision: 0 },
    ...over,
  }
}

test('levels: all-or-nothing offers two, a classified one four, one without reading no Read', () => {
  assert.deepEqual(levelsOf(entry({ applicableEffects: [] })), ['none', 'all'])
  assert.deepEqual(levelsOf(entry()), ['none', 'read', 'custom', 'all'])
  assert.deepEqual(levelsOf(entry({ applicableEffects: ['create', 'edit'] })), [
    'none',
    'custom',
    'all',
  ])
})

const at = (mode: ConnectionPolicyEntry['policy']['mode'], effects: string[] = []) =>
  levelOf(entry({ policy: { mode, effects: effects as never, revision: 1 } }))

test('the pressed button follows the saved choice; unset presses none', () => {
  assert.equal(at('unset'), null)
  assert.equal(at('none'), 'none')
  assert.equal(at('all'), 'all')
  assert.equal(at('selected', ['read']), 'read')
  assert.equal(at('selected', ['read', 'create']), 'custom')
  assert.equal(at('selected', []), 'custom')
})

test('a service offers every level one of its connections can take', () => {
  assert.deepEqual(groupLevels([entry({ applicableEffects: [] })]), ['none', 'all'])
  assert.deepEqual(groupLevels([entry({ applicableEffects: [] }), entry()]), [
    'none',
    'read',
    'custom',
    'all',
  ])
})

test('a service shares a level only when every connection has it', () => {
  const none = entry({ policy: { mode: 'none', effects: [], revision: 1 } })
  const read = entry({ policy: { mode: 'selected', effects: ['read'], revision: 1 } })

  assert.equal(sharedLevel([none, { ...none }]), 'none')
  assert.equal(sharedLevel([none, read]), null)
  assert.equal(sharedLevel([entry(), entry()]), null)
})

test('each level writes the mode the server already takes, with the revision it read', () => {
  const saved = entry({ policy: { mode: 'selected', effects: ['read', 'edit'], revision: 7 } })

  assert.deepEqual(writeFor(saved, 'none'), { mode: 'none', revision: 7 })
  assert.deepEqual(writeFor(saved, 'read'), { mode: 'selected', effects: ['read'], revision: 7 })
  assert.deepEqual(writeFor(saved, 'custom'), {
    mode: 'selected',
    effects: ['read', 'edit'],
    revision: 7,
  })
  assert.deepEqual(writeFor(saved, 'custom', ['delete', 'create']), {
    mode: 'selected',
    effects: ['create', 'delete'],
    revision: 7,
  })
  assert.deepEqual(writeFor(saved, 'all'), { mode: 'all', confirmAllActions: true, revision: 7 })
  assert.deepEqual(writeFor(entry(), 'custom'), { mode: 'selected', effects: [], revision: 0 })
})

test('a level a connection cannot take writes nothing, and custom never adds unknown actions', () => {
  const blunt = entry({ applicableEffects: [] })

  assert.equal(writeFor(blunt, 'read'), null)
  assert.equal(writeFor(blunt, 'custom'), null)
  assert.deepEqual(writeFor(blunt, 'none'), { mode: 'none', revision: 0 })
  assert.equal(writeFor(entry({ applicableEffects: ['edit'] }), 'read'), null)
  assert.deepEqual(writeFor(entry({ applicableEffects: ['edit'] }), 'custom', ['read', 'edit']), {
    mode: 'selected',
    effects: ['edit'],
    revision: 0,
  })
})

test('groups split service and origin, largest first, with the Google catalog slug for the logo', () => {
  const groups = groupByService([
    entry({ connection: 'a' }),
    entry({ connection: 'personal:1', source: 'personal', service: 'google-drive' }),
    entry({ connection: 'b' }),
    entry({ connection: 'mcp:1', source: 'mcp', service: 'mcp', name: 'Docs', account: null }),
    entry({ connection: 'mcp:2', source: 'mcp', service: 'posthog', name: 'Stats', account: null }),
  ])

  assert.deepEqual(
    groups.map(({ key, logoSlug, entries }) => [key, logoSlug, entries.length]),
    [
      ['composio:notion', 'notion', 2],
      ['mcp:mcp', 'mcp', 2],
      ['personal:google-drive', 'googledrive', 1],
    ],
  )
})

test('search finds service, slug, name and account, ignoring case, spaces and accents', () => {
  const sheet = entry({
    service: 'googlesheets',
    name: 'Relatório',
    account: 'vendas@example.test',
  })

  assert.ok(matchesQuery(sheet, 'googlesheets', 'Google Sheets'))
  assert.ok(matchesQuery(sheet, 'googlesheets', 'relatorio'))
  assert.ok(matchesQuery(sheet, 'googlesheets', 'VENDAS@'))
  assert.ok(matchesQuery(sheet, 'googlesheets', '  '))
  assert.equal(matchesQuery(sheet, 'googlesheets', 'notion'), false)
})

test('the filter splits chosen from not chosen', () => {
  const chosen = entry({ policy: { mode: 'none', effects: [], revision: 1 } })

  assert.ok(matchesFilter(entry(), 'unset'))
  assert.equal(matchesFilter(chosen, 'unset'), false)
  assert.ok(matchesFilter(chosen, 'set'))
  assert.ok(matchesFilter(chosen, 'all'))
})

test('the account shows once: never the name repeated', () => {
  assert.deepEqual(accountLabel(entry({ name: 'a@example.test', account: 'a@example.test' })), {
    name: 'a@example.test',
    account: null,
  })
  assert.deepEqual(accountLabel(entry({ name: 'Trabalho', account: 'a@example.test' })), {
    name: 'Trabalho',
    account: 'a@example.test',
  })
  assert.deepEqual(accountLabel(entry({ account: null })), { name: 'Notion 1', account: null })
})

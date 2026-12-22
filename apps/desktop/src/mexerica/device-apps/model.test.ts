// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'

import {
  appRow,
  capabilityText,
  cardItemText,
  cardState,
  cardSummary,
  macApps,
  nowSummary,
  parseDeviceAppCard,
} from './model.ts'
import { operationLabel } from './operations.ts'

import type { DeviceAppGrant, DeviceAppOffer, DeviceAppSystemStatus, ThisMac } from './contract.ts'

const MESSAGES = loadAllLocalesForTest()
const announced = {
  apps: [
    { app: 'calendar', platforms: ['macos', 'ios'], write: true },
    { app: 'notes', platforms: ['macos'], write: true },
    { app: 'contacts', platforms: ['macos', 'ios'], write: false },
    { app: 'location', platforms: ['ios'], write: false },
  ] satisfies DeviceAppOffer[],
}
const mac = (status: DeviceAppSystemStatus): ThisMac => ({
  deviceId: 'mac-1',
  apps: { calendar: status, notes: status, contacts: status },
})
const calendar = announced.apps[0]!
const contacts = announced.apps[2]!
const grant = (access: DeviceAppGrant['access'], extra: Partial<DeviceAppGrant> = {}) => [
  { botId: 'bot-1', deviceId: 'mac-1', app: 'calendar' as const, access, ...extra },
]

test('"This Mac" lists the Mac apps only on a Mac that answered, and never Location', () => {
  assert.deepEqual(
    macApps(announced, mac('authorized'), true).map((o) => o.app),
    ['calendar', 'notes', 'contacts'],
  )
})

test('Windows and Linux, an old server, the flag off or no Mac answer: no "This Mac"', () => {
  // Windows and Linux: the main process answers null, and the renderer is not a Mac either.
  assert.deepEqual(macApps(announced, null, false), [])
  assert.deepEqual(macApps(announced, mac('authorized'), false), [])
  // An old server (404) or one with the flag off announces no app.
  assert.deepEqual(macApps({ apps: [] }, mac('authorized'), true), [])
  assert.deepEqual(macApps(announced, undefined, true), [])
})

test('the system, the grant for this bot and "available now" stay apart', () => {
  const asked = appRow(calendar, mac('not_determined'), [], 'bot-1')

  assert.equal(asked.access, 'none')
  assert.equal(asked.available, false)
  assert.equal(asked.status, '', 'the selected choice already says it')
  assert.equal(asked.block?.action, 'ask')

  const allowedButBlocked = appRow(calendar, mac('denied'), grant('read'), 'bot-1')

  assert.equal(allowedButBlocked.access, 'read')
  assert.equal(allowedButBlocked.available, false)
  assert.equal(allowedButBlocked.block?.action, 'settings', 'no prompt again after a refusal')
  assert.equal(allowedButBlocked.status, 'Allowed for this Bot, but macOS blocks it')

  const ready = appRow(calendar, mac('authorized'), grant('readWrite'), 'bot-1')

  assert.equal(ready.available, true)
  assert.equal(ready.block, null)
  assert.match(ready.status, /add events/)

  const free = appRow(calendar, mac('authorized'), [], 'bot-1')

  assert.equal(free.status, '', 'macOS allows but the Bot has none: nothing repeated')
  assert.equal(free.block, null)

  for (const status of ['restricted', 'write_only'] as const) {
    const row = appRow(calendar, mac(status), grant('read'), 'bot-1')

    assert.equal(row.available, false, status)
    assert.notEqual(row.block?.action, 'ask', status)
  }
  assert.equal(appRow(calendar, mac('restricted'), [], 'bot-1').block?.action, null)
  assert.equal(appRow(calendar, mac('unsupported'), [], 'bot-1').block?.action, null)
})

test('switching the Bot only changes what is shown, never the grants', () => {
  const grants = [
    ...grant('readWrite'),
    { botId: 'bot-2', deviceId: 'mac-1', app: 'calendar' as const, access: 'read' as const },
  ]
  const snapshot = JSON.stringify(grants)
  const one = appRow(calendar, mac('authorized'), grants, 'bot-1')
  const two = appRow(calendar, mac('authorized'), grants, 'bot-2')
  const three = appRow(calendar, mac('authorized'), grants, 'bot-3')

  assert.deepEqual([one.access, two.access, three.access], ['readWrite', 'read', 'none'])
  assert.equal(JSON.stringify(grants), snapshot)
})

test('the summary names the Bot and what it can use right now', () => {
  const rows = (g: ReturnType<typeof grant>) =>
    [calendar, contacts].map((o) => appRow(o, mac('authorized'), g, 'bot-1'))

  assert.equal(nowSummary('Ana', rows([])), 'Right now Ana cannot use any app on this Mac.')
  assert.equal(nowSummary('Ana', rows(grant('read'))), 'Right now Ana can use: Calendar.')
})

test('each capability line says only what the tools really do', () => {
  assert.match(capabilityText('notes', 'readWrite'), /never changes or deletes/)
  assert.match(capabilityText('calendar', 'readWrite'), /asks for your approval/)
  assert.equal(capabilityText('calendar', 'read'), 'Can see your events.')
  assert.equal(capabilityText('contacts', 'read'), 'Can look up your contacts.')
})

test('a grant counts only for its own bot and this Mac', () => {
  assert.equal(appRow(calendar, mac('authorized'), grant('read'), 'bot-2').access, 'none')
  assert.equal(
    appRow(calendar, mac('authorized'), grant('read', { deviceId: 'iphone' }), 'bot-1').access,
    'none',
  )
})

test('writing is offered only where the server offers it', () => {
  assert.deepEqual(
    appRow(calendar, mac('authorized'), [], 'b').choices.map((c) => c.value),
    ['none', 'read', 'readWrite'],
  )
  assert.deepEqual(
    appRow(contacts, mac('authorized'), [], 'b').choices.map((c) => c.value),
    ['none', 'read'],
  )
  const readOnly = appRow(
    { ...calendar, write: false },
    mac('authorized'),
    grant('readWrite'),
    'bot-1',
  )

  assert.equal(readOnly.access, 'read')
  assert.equal(readOnly.status, 'Can see your events.')
})

const input = {
  mexericaDeviceApp: {
    cardId: 'card-1',
    expiresAt: '2026-12-05T12:02:00Z',
    app: 'calendar',
    operation: 'delete_event',
    device: 'Mac da Ana',
    arguments: { title: 'Dentist with Dr. Lima' },
  },
}
const expires = Date.parse('2026-12-05T12:02:00Z')

test('a card reads bot, app, device and action, never the call arguments', () => {
  const card = parseDeviceAppCard(input)

  assert.ok(card)
  assert.deepEqual(Object.keys(card).sort(), ['app', 'cardId', 'device', 'expiresAt', 'operation'])
  const summary = cardSummary(card, 'Agenda Bot')

  assert.equal(summary, 'Agenda Bot asks to use Calendar on Mac da Ana: Delete an event.')
  assert.ok(!summary.includes('Dentist'))
  assert.equal(parseDeviceAppCard({ app: 'calendar', operation: 'list_events' }), null)
  assert.equal(
    parseDeviceAppCard({ mexericaDeviceApp: { ...input.mexericaDeviceApp, app: 'x' } }),
    null,
  )
  assert.equal(operationLabel('something_new'), 'Change something in this app')
})

test('a card is open, then approved, declined or expired', () => {
  const card = parseDeviceAppCard(input)!

  assert.equal(cardState({ state: 'input-available' }, card, expires - 1), 'open')
  assert.equal(cardState({ state: 'input-available' }, card, expires), 'expired')
  assert.equal(
    cardState({ state: 'output-available', output: { approved: true } }, card, 0),
    'approved',
  )
  assert.equal(cardState({ state: 'output-error' }, card, expires - 1), 'declined')
  assert.equal(cardState({ state: 'output-error' }, card, expires + 1), 'expired')
})

test('a removal’s card names the title and start it deletes, and nothing else', () => {
  const item = (value: unknown) =>
    parseDeviceAppCard({ mexericaDeviceApp: { ...input.mexericaDeviceApp, item: value } })?.item
  const event = item({ title: 'T'.repeat(200), start: '2026-12-08T10:00:00-03:00', notes: 'x' })

  assert.deepEqual(event, { title: 'T'.repeat(120), start: Date.parse('2026-12-08T13:00:00Z') })
  const line = cardItemText(event)

  assert.ok(line.startsWith(`${'T'.repeat(120)} · `))
  assert.ok(line.includes('2026') && !line.includes('x'))
  assert.deepEqual(item({ title: 'Pagar', start: 'soon' }), { title: 'Pagar' })
  assert.equal(cardItemText({ title: 'Pagar' }), 'Pagar')
  assert.equal(cardItemText(parseDeviceAppCard(input)?.item), '')
  assert.equal(item({ title: 3 }), undefined)
})

const SCREEN_KEYS = [
  'Device apps',
  'This Mac',
  'Allow in macOS',
  'Open macOS settings',
  'Revoke',
  'Only view|deviceApp',
  'View and create|deviceApp',
  'Bot you are setting up',
  'The access choices below apply only to {bot}.',
  'Shared setting, not only for {bot}. Only Bots set to View and create can write here.',
  'Checking one here does not give {bot} access. Choose View and create above first.',
  'Allowed for this Bot, but macOS blocks it',
  'Approve once',
  'Decline',
  '{bot} asks to use {app} on {device}: {operation}.',
  'Use an app on your device',
  'Could not answer this request',
  'Item|deviceApps',
]

test('every language has the screen, the card, VoiceOver, errors and the tool label', () => {
  for (const [code, messages] of Object.entries(MESSAGES)) {
    for (const key of SCREEN_KEYS) {
      assert.ok(messages[key], `${code}: ${key}`)
      assert.ok(!/composio/i.test(messages[key]!), `${code}: ${key}`)
    }
  }
  assert.equal(MESSAGES['pt-BR']['This Mac'], 'Este Mac')
  assert.equal(MESSAGES['pt-BR']['Device apps'], 'Apps do dispositivo')
  assert.equal(MESSAGES['pt-BR']['Open macOS settings'], 'Abrir Ajustes do macOS')
})

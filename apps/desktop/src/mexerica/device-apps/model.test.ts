// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'

import {
  appRow,
  cardItemText,
  cardState,
  cardSummary,
  macApps,
  operationLabel,
  parseDeviceAppCard,
} from './model.ts'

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
  assert.equal(asked.canAsk, true)
  assert.equal(asked.needsSettings, false)
  assert.equal(asked.canRevoke, false)

  const allowedButBlocked = appRow(calendar, mac('denied'), grant('read'), 'bot-1')

  assert.equal(allowedButBlocked.access, 'read')
  assert.equal(allowedButBlocked.available, false)
  assert.equal(allowedButBlocked.canAsk, false, 'no prompt again after a refusal')
  assert.equal(allowedButBlocked.needsSettings, true)
  assert.equal(allowedButBlocked.availableText, 'Allowed for this Bot, but macOS blocks it')
  assert.equal(allowedButBlocked.canRevoke, true)

  const ready = appRow(calendar, mac('authorized'), grant('readWrite'), 'bot-1')

  assert.equal(ready.available, true)
  assert.equal(ready.availableText, 'Available now')
  assert.equal(ready.systemText, 'Allowed by macOS')

  for (const status of ['restricted', 'write_only'] as const) {
    const row = appRow(calendar, mac(status), grant('read'), 'bot-1')

    assert.equal(row.available, false, status)
    assert.equal(row.needsSettings, true, status)
    assert.equal(row.canAsk, false, status)
  }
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
  'Available now',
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

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'

import { savedAccess } from './access-change.ts'
import { appRows, holdersText, isUnverified, localStatus } from './app-rows.ts'
import {
  capabilityText,
  cardItemText,
  cardState,
  cardSummary,
  macApps,
  macBlock,
  otherMacBlock,
  parseDeviceAppCard,
} from './model.ts'
import { operationLabel } from './operations.ts'

import type {
  DeviceAppGrant,
  DeviceAppOffer,
  DeviceAppSystemStatus,
  DeviceStatus,
} from './contract.ts'

const MESSAGES = loadAllLocalesForTest()
const announced = {
  apps: [
    { app: 'calendar', platforms: ['macos', 'ios'], write: true },
    { app: 'notes', platforms: ['macos'], write: true },
    { app: 'contacts', platforms: ['macos', 'ios'], write: false },
    { app: 'location', platforms: ['ios'], write: false },
  ] satisfies DeviceAppOffer[],
}
const offers = macApps(announced)
const bots = [
  { sessionId: 'bot-1', title: 'Ana' },
  { sessionId: 'bot-2', title: 'Bia' },
  { sessionId: 'bot-3', title: '' },
]
const grants: DeviceAppGrant[] = [
  { botId: 'bot-1', deviceId: 'mac-1', app: 'calendar', access: 'readWrite' },
  { botId: 'bot-2', deviceId: 'mac-1', app: 'calendar', access: 'read' },
  { botId: 'bot-2', deviceId: 'mac-2', app: 'notes', access: 'read' },
]
const rowsOn = (deviceId: string, status: DeviceStatus, list = offers) =>
  appRows(
    list,
    status,
    bots,
    (botId, app) => savedAccess(grants, botId, deviceId, app),
    (app, system) => macBlock(app, system),
  )
const ready = (system: DeviceAppSystemStatus): DeviceStatus => ({
  state: 'ready',
  apps: { calendar: system, notes: system, contacts: system },
})

test('a Mac is offered the Mac apps the server announced, and never Location', () => {
  assert.deepEqual(
    offers.map((o) => o.app),
    ['calendar', 'notes', 'contacts'],
  )
  assert.deepEqual(macApps({ apps: [] }), [], 'an old server or one with the flag off')
})

test('this computer answers in the same words as another one', () => {
  assert.deepEqual(localStatus({ deviceId: 'mac-1', apps: { calendar: 'denied' } }), {
    state: 'ready',
    apps: { calendar: 'denied' },
  })
  assert.deepEqual(localStatus({ unsupported: true }), { state: 'unsupported' })
  assert.deepEqual(localStatus(null), { state: 'unknown' }, 'no answer is not "no app"')
})

test('each app names the Bots with access on that computer only, and by level', () => {
  const [calendar, notes] = rowsOn('mac-1', ready('authorized'))

  assert.equal(holdersText(calendar!.holders), 'View and create: Ana · Only view: Bia')
  assert.equal(calendar!.block, null)
  assert.equal(holdersText(notes!.holders), 'No Bot has access.')
  assert.equal(holdersText(rowsOn('mac-2', ready('authorized'))[1]!.holders), 'Only view: Bia')
})

test('writing is offered only where the server offers it', () => {
  const levels = rowsOn('mac-1', ready('authorized')).map((row) => row.levels)

  assert.deepEqual(levels[0], ['none', 'read', 'readWrite'])
  assert.deepEqual(levels[2], ['none', 'read'])
  const [readOnly] = rowsOn('mac-1', ready('authorized'), [{ ...offers[0]!, write: false }])

  assert.equal(holdersText(readOnly!.holders), 'Only view: Ana and Bia')
})

test('while the computer does not answer, saved access can only be taken away', () => {
  for (const state of ['offline', 'unknown', 'unsupported'] as const) {
    const rows = rowsOn('mac-1', { state })

    assert.deepEqual(
      rows.map((row) => [row.app, row.levels]),
      [['calendar', ['none']]],
      state,
    )
    assert.deepEqual(rowsOn('mac-3', { state }), [], state)
  }
  const partly = rowsOn('mac-1', { state: 'ready', apps: { contacts: 'authorized' } })

  assert.deepEqual(
    partly.map((row) => [row.app, row.levels.length]),
    [
      ['calendar', 1],
      ['contacts', 2],
    ],
  )
  assert.ok(isUnverified(offers, { state: 'ready', apps: { contacts: 'authorized' } }))
  assert.ok(isUnverified(offers, { state: 'unknown' }))
  assert.ok(!isUnverified(offers, ready('unsupported')))
  assert.ok(!isUnverified(offers, { state: 'offline' }))
})

test('what macOS says never changes who the person allowed, and only this Mac offers a button', () => {
  for (const [system, action] of [
    ['not_determined', 'ask'],
    ['denied', 'settings'],
    ['write_only', 'settings'],
    ['restricted', null],
  ] as const) {
    const [row] = rowsOn('mac-1', ready(system))

    assert.equal(row!.block?.action, action, system)
    assert.equal(row!.holders.length, 2, system)
    assert.equal(otherMacBlock('calendar', system, 'Office')?.action, null, system)
    assert.match(otherMacBlock('calendar', system, 'Office')!.text, /Office/)
  }
  assert.equal(otherMacBlock('calendar', 'authorized', 'Office'), null)
  assert.deepEqual(
    rowsOn('mac-1', ready('unsupported')).map((row) => row.levels),
    [['none']],
  )
})

test('each capability line says only what the tools really do', () => {
  assert.match(capabilityText('notes', 'readWrite'), /never changes or deletes/)
  assert.match(capabilityText('calendar', 'readWrite'), /asks for your approval/)
  assert.equal(capabilityText('calendar', 'read'), 'Can see your events.')
  assert.equal(capabilityText('contacts', 'read'), 'Can look up your contacts.')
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
  'Who can access {app}',
  'All my Bots ({count})',
  'Bots you do not check stay as they are. Bots you create later start with no access.',
  'One choice for all your Bots. Only Bots set to View and create can write here.',
  'macOS on {computer} does not let Mexerica use {app} yet. Allow it on that computer: it cannot be done from here.',
  '{computer} is offline. Until it connects, you can only remove access that is already saved.',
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
  assert.equal(MESSAGES['pt-BR']['Device apps'], 'Apps dos dispositivos')
  assert.equal(MESSAGES['pt-BR']['Open macOS settings'], 'Abrir Ajustes do macOS')
})

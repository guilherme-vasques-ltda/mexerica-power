import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { DEFAULT_DESTINATION } from '../../../../src/mexerica/device-apps/contract.ts'
import { setMessages } from '../../i18n.ts'

import {
  destinationsOf,
  destinationStore,
  RELEASED_BY_DEFAULT,
  runWithReleased,
} from './destinations.ts'
import { parseCall } from './ops.ts'
import { CallError } from './protocol.ts'

import type { HelperRequest } from './protocol.ts'

const PT_BR = new URL('../../../../src/i18n/locales/pt-BR.json', import.meta.url)
const fresh = () =>
  path.join(mkdtempSync(path.join(tmpdir(), 'device-app-destinations-')), 'd.json')

/** What the helper's `list_destinations` answers on a Mac with full access. */
const listed = (defaultId: string) => ({
  ok: true,
  data: {
    status: 'authorized',
    items: [
      { id: 'cal-home', title: 'Casa', default: defaultId === 'cal-home', local: true },
      { id: 'cal-work', title: 'Trabalho', default: defaultId === 'cal-work', local: false },
      { id: 'cal-family', title: 'Família', default: defaultId === 'cal-family', local: false },
    ],
  },
})
const refuse = (message: string) => async () => ({
  ok: false,
  error: { code: 'unsupported', message },
})
const releasedIds = (answer: ReturnType<typeof destinationsOf>) =>
  answer.items.filter((item) => item.released).map((item) => item.id)

test('with nothing saved, the default calendar, list and Notes folder are released', () => {
  const store = destinationStore(fresh())

  assert.deepEqual(store.read(), RELEASED_BY_DEFAULT)
  assert.deepEqual(store.read().calendar, [DEFAULT_DESTINATION])
  assert.deepEqual(store.read().notes, [DEFAULT_DESTINATION])
  assert.deepEqual(releasedIds(destinationsOf(listed('cal-home'), store.read().calendar)), [
    'cal-home',
  ])
})

test('a calendar not checked is not released; once checked it is', () => {
  const store = destinationStore(fresh())

  assert.ok(
    !releasedIds(destinationsOf(listed('cal-home'), store.read().calendar)).includes('cal-work'),
  )
  store.set('calendar', ['cal-work'], true)
  assert.deepEqual(releasedIds(destinationsOf(listed('cal-home'), store.read().calendar)), [
    'cal-home',
    'cal-work',
  ])
  store.set('calendar', ['cal-work'], false)
  assert.deepEqual(releasedIds(destinationsOf(listed('cal-home'), store.read().calendar)), [
    'cal-home',
  ])
})

test('the marker follows the default: a new default is released, the old one no longer', () => {
  const released = destinationStore(fresh()).read().calendar

  assert.deepEqual(releasedIds(destinationsOf(listed('cal-family'), released)), ['cal-family'])
})

test('a checked calendar stays released after it stops being the default', () => {
  const store = destinationStore(fresh())

  store.set('calendar', ['cal-work'], true)
  assert.deepEqual(releasedIds(destinationsOf(listed('cal-work'), store.read().calendar)), [
    'cal-work',
  ])
  assert.deepEqual(releasedIds(destinationsOf(listed('cal-family'), store.read().calendar)), [
    'cal-work',
    'cal-family',
  ])
})

test('the saved list keeps ids and the marker only, never a title, readable by this user only', () => {
  const file = fresh()
  const store = destinationStore(file)
  const shown = destinationsOf(listed('cal-home'), store.read().calendar)

  for (const item of shown.items) store.set('calendar', [item.id], true)
  store.set('reminders', [DEFAULT_DESTINATION], false)
  const text = readFileSync(file, 'utf8')

  for (const item of shown.items) assert.ok(!text.includes(item.title), item.title)
  assert.deepEqual(JSON.parse(text), {
    calendar: [DEFAULT_DESTINATION, 'cal-home', 'cal-work', 'cal-family'],
    reminders: [],
    notes: [DEFAULT_DESTINATION],
  })
  assert.equal(statSync(file).mode & 0o777, 0o600)
})

test('a list file that cannot be read releases nothing, never the default', () => {
  for (const corrupt of [
    '{"calendar": ["default"]',
    '[]',
    '{"calendar": "default"}',
    'null',
    '{"calendar": [], "reminders": [], "notes": "default"}',
    '{"calendar": [], "reminders": [], "notes": [""]}',
  ]) {
    const file = fresh()

    writeFileSync(file, corrupt)
    assert.deepEqual(
      destinationStore(file).read(),
      { calendar: [], reminders: [], notes: [] },
      corrupt,
    )
  }
})

test('a file saved before Notes keeps its choices, and only the default Notes folder is released', () => {
  const file = fresh()

  writeFileSync(file, '{"calendar": ["cal-work"], "reminders": []}')
  const store = destinationStore(file)

  assert.deepEqual(store.read(), {
    calendar: ['cal-work'],
    reminders: [],
    notes: [DEFAULT_DESTINATION],
  })
  store.set('notes', [DEFAULT_DESTINATION], false)
  assert.deepEqual(store.read(), { calendar: ['cal-work'], reminders: [], notes: [] })
  store.set('notes', ['folder-1'], true)
  assert.deepEqual(store.read().notes, ['folder-1'])
})

test('without full access the screen gets no calendar and what macOS says', () => {
  assert.deepEqual(
    destinationsOf({ ok: true, data: { status: 'denied', items: [] } }, ['default']),
    {
      status: 'denied',
      items: [],
    },
  )
  assert.deepEqual(destinationsOf(null, ['default']), { status: 'unsupported', items: [] })
})

test("a bot's call cannot list destinations or carry its own released list", () => {
  for (const app of ['calendar', 'reminders', 'notes'])
    assert.throws(
      () => parseCall({ app, op: 'list_destinations', args: {} }),
      (error: unknown) => error instanceof CallError && error.code === 'unsupported',
    )
  const parsed = parseCall({
    app: 'calendar',
    op: 'list_calendars',
    args: { released: ['cal-work'] },
  })

  assert.deepEqual(parsed.args, {})
})

test('Calendar, Reminders and Notes calls carry what the person released, read when the call runs', async () => {
  const seen: HelperRequest[] = []
  const run = async (request: HelperRequest) => {
    seen.push(request)

    return { ok: true, data: {} }
  }
  const released = { calendar: ['cal-work'], reminders: [DEFAULT_DESTINATION], notes: ['f-1'] }

  await runWithReleased(
    { app: 'calendar', op: 'create_event', args: { title: 'x' } },
    () => released,
    run,
  )
  await runWithReleased({ app: 'reminders', op: 'list_lists', args: {} }, () => released, run)
  await runWithReleased({ app: 'notes', op: 'create_note', args: {} }, () => released, run)
  await runWithReleased({ app: 'contacts', op: 'search_contacts', args: {} }, () => released, run)
  assert.deepEqual(
    seen.map((request) => request.args),
    [
      { title: 'x', released: ['cal-work'] },
      { released: [DEFAULT_DESTINATION] },
      { released: ['f-1'] },
      {},
    ],
  )
})

test('not released answers unsupported with its code and the text in the app language', async () => {
  const request: HelperRequest = { app: 'calendar', op: 'create_event', args: {} }

  setMessages(JSON.parse(readFileSync(PT_BR, 'utf8')) as Record<string, string>)
  try {
    assert.deepEqual(
      await runWithReleased(request, () => RELEASED_BY_DEFAULT, refuse('calendar_not_released')),
      {
        ok: false,
        error: {
          code: 'unsupported',
          message: 'calendar_not_released: Este calendário não está liberado para os Agentes',
        },
      },
    )
    assert.deepEqual(
      await runWithReleased(request, () => RELEASED_BY_DEFAULT, refuse('list_not_released')),
      {
        ok: false,
        error: {
          code: 'unsupported',
          message: 'list_not_released: Esta lista não está liberada para os Agentes',
        },
      },
    )
    assert.deepEqual(
      await runWithReleased(
        { app: 'notes', op: 'create_note', args: {} },
        () => RELEASED_BY_DEFAULT,
        refuse('folder_not_released'),
      ),
      {
        ok: false,
        error: {
          code: 'unsupported',
          message: 'folder_not_released: Esta pasta do Notas não está liberada para os Agentes',
        },
      },
    )
    const other = { ok: false, error: { code: 'unsupported', message: 'something else' } }

    assert.deepEqual(
      await runWithReleased(
        request,
        () => RELEASED_BY_DEFAULT,
        async () => other,
      ),
      other,
    )
  } finally {
    setMessages({})
  }
})

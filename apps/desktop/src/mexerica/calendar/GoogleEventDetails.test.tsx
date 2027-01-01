import assert from 'node:assert/strict'

import { mock, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { GoogleCalendarEvent } from '../../../shared/mexerica/google-calendar'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'pt-BR')

const opened: string[] = []
const copied: string[] = []
let refuseOpen = false
const state = {
  google: { available: true },
  feeds: { available: false },
  feedList: [],
  accounts: [{ id: 'a', email: 'ana@example.test', label: 'Trabalho', status: 'active' }],
}

Object.assign(dom, {
  api: {
    mexericaGoogleCalendarList: async () => state,
    appOpenExternal: async (url: string) => {
      if (refuseOpen) throw new Error('refused')
      opened.push(url)
    },
  },
})
Object.defineProperty(dom.navigator, 'clipboard', {
  value: { writeText: async (value: string) => void copied.push(value) },
})
mock.module('./WhereToCreate', () => ({ WhereToCreate: () => null }))

const { createRoot } = await import('react-dom/client')
const { toast } = await import('../../components/ui/toast')
const { parseGoogleCalendarEvent } = await import('../../../shared/mexerica/google-calendar')
const { eventName } = await import('./calendarData')
const { googleOccurrences } = await import('./calendarGoogle')
const { GoogleEventDetails } = await import('./GoogleEventDetails')

const MEET = 'https://meet.example.test/sala'
const PAGE = 'https://www.google.com/calendar/event?eid=abc'
const ACTIONS = ['Entrar na reunião', 'Copiar link da reunião', 'Abrir no Google Agenda']
const base: GoogleCalendarEvent = {
  id: 'e',
  source: 'google',
  accountId: 'a',
  calendarId: 'c',
  calendarName: 'Equipe',
  title: 'Revisão',
  start: '2030-05-02T10:00:00Z',
  end: '2030-05-02T11:00:00Z',
  allDay: false,
  location: 'Sala 2',
  attendees: [
    { email: 'bia@example.test', self: false, organizer: true, responseStatus: 'accepted' },
    { email: 'ana@example.test', self: true, organizer: false, responseStatus: 'needsAction' },
  ],
  recurring: false,
  canEdit: false,
  htmlLink: PAGE,
  meetingLink: MEET,
}

const occurrence = (event: GoogleCalendarEvent) =>
  googleOccurrences([event], new Date('2030-05-01'), new Date('2030-05-04'))[0]

async function open(change: Partial<GoogleCalendarEvent> = {}) {
  const mount = document.createElement('div')

  document.body.append(mount)
  const root = createRoot(mount)

  await act(async () =>
    root.render(
      createElement(GoogleEventDetails, {
        row: occurrence({ ...base, ...change }),
        teamId: 't',
        timeZone: 'America/Sao_Paulo',
        onDone: () => {},
      }),
    ),
  )
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
  const buttons = () => [...mount.querySelectorAll('button')]
  const labels = () => buttons().map((button) => button.textContent ?? '')
  const press = (label: string) =>
    act(async () =>
      buttons()
        .find((button) => button.textContent === label)
        ?.click(),
    )

  return {
    mount,
    buttons,
    labels,
    press,
    text: () => mount.textContent ?? '',
    close: () => act(async () => root.unmount()),
  }
}

test('the card shows where it came from, the guests and three separate actions', async () => {
  const card = await open({ canEdit: true })

  assert.match(card.text(), /Equipe · Trabalho/u)
  assert.match(card.text(), /bia@example\.test · Organiza · Aceitou/u)
  assert.match(card.text(), /ana@example\.test · Você · Sem resposta/u)
  assert.deepEqual(card.labels(), [...ACTIONS, 'Excluir', 'Editar'])
  opened.length = 0
  copied.length = 0
  const success = spyOn(toast, 'success')

  await card.press(ACTIONS[0])
  await card.press(ACTIONS[1])
  await card.press(ACTIONS[2])
  assert.deepEqual(opened, [MEET, PAGE])
  assert.deepEqual(copied, [MEET])
  assert.equal(success.mock.calls.length, 1)
  success.mockRestore()
  await card.close()
})

test('the account is its e-mail without a nickname, and a link calendar shows only its name', async () => {
  state.accounts[0].label = null as unknown as string
  const { queryClient } = await import('../../lib/query/client')

  queryClient.clear()
  const own = await open()

  assert.match(own.text(), /Equipe · ana@example\.test/u)
  await own.close()
  const feed = await open({ source: 'feed', accountId: undefined, feedId: 'f' })

  assert.doesNotMatch(feed.text(), /Equipe ·/u)
  await feed.close()
  state.accounts[0].label = 'Trabalho'
  queryClient.clear()
})

test('without a meeting link there is nothing to join or copy', async () => {
  const card = await open({ meetingLink: undefined })

  assert.deepEqual(card.labels(), [ACTIONS[2]])
  await card.close()
})

test('refuses addresses that are not https, carry a user or are not on Google', async () => {
  for (const address of [
    'http://meet.example.test/sala',
    ['javascript', 'alert(1)'].join(':'),
    'https://user:secret@meet.example.test/sala',
  ]) {
    assert.equal(
      parseGoogleCalendarEvent({ ...base, meetingLink: address })?.meetingLink,
      undefined,
    )
    const card = await open({ meetingLink: address, htmlLink: address })

    assert.deepEqual(card.labels(), [])
    await card.close()
  }
  for (const page of ['https://google.com.example.test/e', 'https://evilgoogle.com/e']) {
    const card = await open({ meetingLink: undefined, htmlLink: page })

    assert.deepEqual(card.labels(), [])
    await card.close()
  }
})

test('a busy time says only that, with no guests, place or meeting', async () => {
  const busy = { ...base, title: '', busyOnly: true as const }
  const card = await open(busy)

  assert.equal(eventName(occurrence(busy)), 'Ocupado')
  assert.match(card.text(), /Este calendário só mostra que o horário está ocupado\./u)
  assert.doesNotMatch(card.text(), /Sala 2|example\.test\/sala|bia@|Convidados/u)
  assert.deepEqual(card.labels(), [ACTIONS[2]])
  assert.equal(eventName(occurrence({ ...base, title: '' })), 'Sem título')
  await card.close()
})

test('an occurrence of a repeating event says it repeats', async () => {
  const card = await open({ recurring: true })

  assert.match(card.text(), /Se repete/u)
  await card.close()
  const once = await open()

  assert.doesNotMatch(once.text(), /Se repete/u)
  await once.close()
})

test('HTML from the invitation stays text', async () => {
  const html = '<img src=x onerror="alert(1)"><a href="https://example.test">entre</a>'
  const card = await open({ location: html, title: html })

  assert.ok(card.text().includes(html))
  assert.equal(card.mount.querySelector('img, a'), null)
  assert.equal(eventName(occurrence({ ...base, title: html })), html)
  await card.close()
})

test('the three actions are focusable native buttons, in the order shown', async () => {
  const card = await open()

  assert.deepEqual(card.labels(), ACTIONS)
  for (const button of card.buttons()) {
    assert.equal(button.tagName, 'BUTTON')
    assert.equal(button.type, 'button')
    assert.equal(button.tabIndex, 0)
    assert.equal(button.disabled, false)
    button.focus()
    assert.equal(document.activeElement, button)
  }
  await card.close()
})

test('a link that does not open is said in a toast', async () => {
  const error = spyOn(toast, 'error')
  const card = await open()

  refuseOpen = true
  await card.press(ACTIONS[0])
  assert.equal(error.mock.calls.length, 1)
  refuseOpen = false
  error.mockRestore()
  await card.close()
})

test('an older server without the new fields, or odd values, keeps the event', async () => {
  const { meetingLink: _link, ...old } = base
  const parsed = parseGoogleCalendarEvent(old)

  assert.ok(parsed && !('meetingLink' in parsed) && !('busyOnly' in parsed))
  const odd = parseGoogleCalendarEvent({ ...old, meetingLink: 7, busyOnly: 'yes' })

  assert.ok(odd && !('meetingLink' in odd) && !('busyOnly' in odd))
  const card = await open({ ...parsed, meetingLink: parsed.meetingLink })

  assert.deepEqual(card.labels(), [ACTIONS[2]])
  await card.close()
})

test('the actions come before the guest list, so a long one does not push them away', async () => {
  const card = await open()
  const last = card.buttons()[ACTIONS.length - 1]
  const guests = card.mount.querySelector('ul')

  assert.ok(guests && last.compareDocumentPosition(guests) & Node.DOCUMENT_POSITION_FOLLOWING)
  await card.close()
})

test('an account that is not on the list leaves only the calendar name', async () => {
  const card = await open({ accountId: 'gone' })
  const lines = [...card.mount.querySelectorAll('p')].map((line) => line.textContent)

  assert.ok(lines.includes('Equipe'))
  await card.close()
})

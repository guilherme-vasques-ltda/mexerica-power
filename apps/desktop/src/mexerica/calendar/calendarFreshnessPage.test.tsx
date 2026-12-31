// Calendars that fail, answer late or lose their account, through the real page, hook and query
// client, with Google simulated.
import assert from 'node:assert/strict'

import { afterAll, afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type {
  GoogleCalendarEvents,
  GoogleCalendarSource,
} from '../../../shared/mexerica/google-calendar'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'en')
dom.localStorage.setItem('mexerica.automationCalendar.filtersHidden', '0')

const zone = process.env.TZ
const { notifyManager, QueryClientProvider } = await import('@tanstack/react-query')

notifyManager.setScheduler(queueMicrotask)

const account = (id: string, name: string) => ({
  id,
  email: `${id}@example.test`,
  label: name,
  status: 'active' as 'active' | 'reconnect',
  hiddenCalendarIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
})
let accounts = [account('ana', 'Home'), account('work', 'Office')]

type Asked = { team: string; from: string; answer: (value: GoogleCalendarEvents | Error) => void }

const asked: Asked[] = []
let lists = 0
/** Whether listing the accounts fails, and whether the server is from before calendars. */
let listing: 'ok' | 'fails' | 'none' = 'ok'
const api: Record<string, unknown> = {
  apiUrlSync: () => 'https://server.test',
  agentListTriggers: async () => [],
  mexericaGoogleCalendarList: async () => {
    lists += 1
    if (listing === 'fails') throw new Error('request timed out')
    if (listing === 'none') return null

    return {
      google: { available: true },
      feeds: { available: false },
      accounts: accounts.map((item) => ({ ...item })),
      feedList: [],
    }
  },
  mexericaGoogleCalendarEvents: (team: string, from: string) =>
    new Promise((resolve, reject) => {
      asked.push({
        team,
        from,
        answer: (value) => (value instanceof Error ? reject(value) : resolve(value)),
      })
    }),
}

Object.assign(dom, {
  api: new Proxy(api, {
    get: (known, key: string) =>
      known[key] ?? (key.startsWith('on') ? () => () => undefined : async () => null),
  }),
})
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: [] }),
}))
mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => {} },
  toast: { success: () => undefined, error: () => undefined, apiError: () => undefined },
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { AutomationCalendarView } = await import('./AutomationCalendarView')

/** An event today, or `days` from today, at noon. */
const event = (title: string, accountId: string, days = 0) => {
  const at = new Date()

  at.setHours(12, 0, 0, 0)
  at.setDate(at.getDate() + days)

  return {
    id: title,
    source: 'google' as const,
    accountId,
    calendarId: 'c',
    calendarName: 'Calendar',
    title,
    start: at.toISOString(),
    end: new Date(at.getTime() + 3_600_000).toISOString(),
    allDay: false,
    location: null,
    attendees: [],
    recurring: false,
    canEdit: false,
    htmlLink: null,
  }
}
const source = (
  id: string,
  status: GoogleCalendarSource['status'] = 'complete',
  extra: Partial<GoogleCalendarSource> = {},
): GoogleCalendarSource => ({
  kind: 'google',
  id,
  name: id === 'ana' ? 'Home' : 'Office',
  status,
  ...(status === 'unavailable' ? {} : { readAt: new Date(Date.now() - 120_000).toISOString() }),
  ...extra,
})
const good = (suffix = '') => ({
  events: [event(`Dentist${suffix}`, 'ana'), event(`Planning${suffix}`, 'work')],
  sources: [source('ana'), source('work')],
})
const workOnly = { events: [event('Planning', 'work')], sources: [source('work')] }

const pause = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
const page = () => dom.document.body.textContent ?? ''
const notice = () =>
  [...dom.document.querySelectorAll('[role="status"]')]
    .map((node) => node.textContent ?? '')
    .find((text) => text.includes('may not be free')) ?? ''
const reading = () => page().includes('Reading your calendars. Empty times may not be free.')
const tryAgain = () =>
  [...dom.document.querySelectorAll('button')].some((node) => node.textContent === 'Try again')
/** The card over an empty grid; the sidebar's own line about automations is not it. */
const emptyClaim = () =>
  [...dom.document.querySelectorAll('[role="status"]')].some((node) =>
    /No events|No automations/u.test(node.textContent ?? ''),
  )
let unmount: (() => Promise<void>) | undefined

async function mount(team = 'team-a') {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = async (teamId: string) => {
    await act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(AutomationCalendarView, {
            key: teamId,
            teamId,
            userId: 'u',
            onOpenConversation: () => undefined,
          }),
        ),
      ),
    )
    await pause()
  }

  unmount = async () => {
    await act(async () => root.unmount())
    container.remove()
  }
  await render(team)

  return { render, container }
}

const answer = async (value: GoogleCalendarEvents | Error, request = asked.at(-1)!) => {
  await act(async () => request.answer(value))
  await pause()
}
const readAgain = async () => {
  await act(async () => {
    void queryClient.invalidateQueries({ queryKey: ['team'] })
  })
  await pause()
}
const press = async (key: string) => {
  const calendar = dom.document.querySelector('.\\@container')!

  await act(async () => {
    calendar.dispatchEvent(new dom.KeyboardEvent('keydown', { key, bubbles: true }))
  })
  await pause()
}
const click = async (label: string) => {
  const button = [...dom.document.querySelectorAll('button')].find(
    (node) => node.textContent === label,
  )!

  await act(async () => button.click())
  await pause()
}

afterEach(async () => {
  await unmount?.()
  unmount = undefined
  await queryClient.cancelQueries()
  queryClient.clear()
  asked.length = 0
  lists = 0
  listing = 'ok'
  accounts = [account('ana', 'Home'), account('work', 'Office')]
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})
afterAll(() => dom.happyDOM.close())

test('reading, then up to date: the notice goes away and each calendar says when', async () => {
  await mount()
  assert.equal(reading(), true)
  assert.match(page(), /Reading…/u)
  assert.equal(emptyClaim(), false)

  await answer(good())
  assert.equal(notice(), '')
  assert.match(page(), /Updated 2 min\. ago/u)
})

test('a failed account keeps its last events, warns, and Try again brings it back', async () => {
  await mount()
  await answer(good())
  await readAgain()
  const before = lists

  await answer({
    events: workOnly.events,
    sources: [source('ana', 'unavailable', { reason: 'rate_limited' }), source('work')],
  })
  assert.match(page(), /Dentist/u)
  assert.match(page(), /Not updated · last read 2 min\. ago/u)
  assert.match(notice(), /Home/u)
  assert.doesNotMatch(notice(), /Office/u)
  assert.equal(lists, before + 1, 'the accounts are listed once more')
  const reads = asked.length

  await pause()
  assert.equal(asked.length, reads, 'listing the accounts does not read the events again')

  await click('Try again')
  await answer(good())
  assert.equal(notice(), '')
})

test('a 429 on every calendar of an account keeps its events, with their age', async () => {
  await mount()
  await answer(good())
  await readAgain()
  const before = lists

  await answer({
    events: workOnly.events,
    sources: [
      source('ana', 'partial', { reason: 'rate_limited', readAt: undefined }),
      source('work'),
    ],
  })
  assert.match(page(), /Dentist/u)
  assert.match(page(), /Not updated · last read 2 min\. ago/u)
  assert.match(notice(), /Home/u)
  assert.equal(lists, before + 1)
})

test('a partial or never read calendar is never shown as free', async () => {
  await mount()
  await answer({ events: [], sources: [source('ana', 'partial'), source('work')] })
  assert.match(page(), /Incomplete/u)
  assert.match(notice(), /Home/u)
  assert.equal(emptyClaim(), false)

  await press('ArrowRight')
  await answer({
    events: [],
    sources: [source('ana', 'unavailable', { reason: 'failed' }), source('work')],
  })
  assert.match(page(), /Could not read/u)
  assert.equal(emptyClaim(), false)

  await readAgain()
  await answer({ events: [], sources: [source('ana'), source('work')] })
  assert.equal(notice(), '')
  assert.equal(emptyClaim(), true)
})

test('the whole read failing marks every calendar', async () => {
  await mount()
  await answer(good())
  await readAgain()
  await answer(Object.assign(new Error('offline'), { message: 'request timed out' }))
  assert.match(page(), /Dentist/u)
  assert.match(notice(), /Home and Office/u)
  assert.match(page(), /Not updated/u)
})

test('answers out of order stay in their own window', async () => {
  await mount()
  await answer(good())
  await press('ArrowRight')
  const next = asked.at(-1)!

  assert.equal(reading(), true)
  await press('ArrowRight')
  const after = asked.at(-1)!

  assert.notEqual(next.from, after.from)
  await answer({ events: [event('Later', 'ana', 14)], sources: good().sources }, after)
  await answer(
    {
      events: [event('Sooner', 'ana', 7)],
      sources: [source('ana', 'partial'), source('work')],
    },
    next,
  )
  assert.match(page(), /Later/u)
  assert.doesNotMatch(page(), /Sooner|Incomplete/u)
  assert.equal(notice(), '')
  // The window the late answer belongs to kept it.
  await press('ArrowLeft')
  assert.match(page(), /Sooner/u)
  assert.match(page(), /Incomplete/u)
})

test('another team never gets this team’s answer, late or kept', async () => {
  const { render } = await mount()
  const first = asked.at(-1)!

  await render('team-b')
  const second = asked.at(-1)!

  assert.equal(second.team, 'team-b')
  await answer(good(' A'), first)
  assert.doesNotMatch(page(), /Dentist A/u)
  assert.match(page(), /Reading…/u)
  await answer({ events: [], sources: [source('ana', 'unavailable'), source('work')] }, second)
  assert.doesNotMatch(page(), /Dentist A/u)
  assert.match(page(), /Could not read/u)
})

test('an account to connect again loses its events, which do not come back', async () => {
  await mount()
  await answer(good())
  await readAgain()
  accounts = [{ ...accounts[0]!, status: 'reconnect' }, accounts[1]!]
  await answer({
    events: workOnly.events,
    sources: [source('ana', 'unavailable', { reason: 'reconnect' }), source('work')],
  })
  assert.doesNotMatch(page(), /Dentist/u)
  assert.match(page(), /Connect again/u)
  assert.match(notice(), /Home/u)

  // Signed in again, and the next read fails: nothing from before is shown.
  accounts = [account('ana', 'Home'), accounts[1]!]
  await readAgain()
  await answer({
    events: workOnly.events,
    sources: [source('ana', 'unavailable', { reason: 'failed' }), source('work')],
  })
  assert.doesNotMatch(page(), /Dentist/u)
  assert.match(page(), /Could not read/u)
})

test('a revoked account is removed from every window kept', async () => {
  await mount()
  await answer(good())
  accounts = [accounts[1]!]
  await act(async () => {
    void queryClient.invalidateQueries({ queryKey: ['team', 'team-a', 'google-calendar'] })
  })
  await pause()
  assert.doesNotMatch(page(), /Dentist|Home/u)
  await answer(workOnly)
  assert.match(page(), /Planning/u)
  assert.equal(notice(), '')
})

test('another time zone is another window: nothing read in the first one is reused', async () => {
  process.env.TZ = 'America/Sao_Paulo'
  await mount()
  await answer(good())
  await unmount!()
  process.env.TZ = 'Asia/Tokyo'
  await mount()
  const [before, after] = [asked[0]!, asked.at(-1)!]

  assert.notEqual(before.from, after.from)
  await answer({ events: [], sources: [source('ana', 'unavailable'), source('work')] })
  assert.doesNotMatch(page(), /Dentist/u)
  assert.match(page(), /Could not read/u)
})

test('a server without readAt shows the state and no time', async () => {
  await mount()
  await answer({
    events: good().events,
    sources: good().sources.map(({ readAt: _readAt, ...rest }) => rest),
  })
  assert.match(page(), /Updated/u)
  assert.doesNotMatch(page(), /ago/u)
  assert.equal(notice(), '')
})

test('only a calendar on screen is named in the notice', async () => {
  dom.localStorage.setItem('mexerica.automationCalendar.hidden.team-a', '["google:ana"]')
  await mount()
  await answer({ events: [], sources: [source('ana', 'partial'), source('work')] })
  assert.equal(notice(), '')
  assert.match(page(), /Incomplete/u)
  dom.localStorage.removeItem('mexerica.automationCalendar.hidden.team-a')
})

test('reading is a neutral line; a calendar that failed is warned about on its own', async () => {
  await mount()
  await answer(good())
  await press('ArrowRight')
  assert.equal(reading(), true)
  assert.equal(notice().includes('Not fully read'), false)
  assert.equal(tryAgain(), false)
  assert.equal(dom.document.querySelector('[role="status"] svg'), null)

  // An account the answer leaves out is not read, while the other window is still on its way.
  accounts = [...accounts, account('new', 'School')]
  await answer(good())
  await press('ArrowRight')
  await answer({
    events: [],
    sources: [source('ana', 'unavailable', { reason: 'failed' }), source('work')],
  })
  await act(async () => {
    void queryClient.invalidateQueries({ queryKey: ['team', 'team-a', 'google-calendar'] })
  })
  await pause()
  // School is still on its way, so only the calendar that failed is named.
  assert.match(notice(), /Not fully read: Home\./u)
  assert.match(page(), /School/u)
  assert.equal(tryAgain(), true)
})

test('a list of calendars that cannot be loaded is warned about and can be tried again', async () => {
  listing = 'fails'
  await mount()
  assert.match(page(), /Could not load your calendars/u)
  assert.equal(emptyClaim(), false)

  listing = 'ok'
  await click('Try again')
  await answer(good())
  assert.doesNotMatch(page(), /Could not load your calendars/u)
  assert.match(page(), /Dentist/u)
})

test('a server from before calendars has no notice', async () => {
  listing = 'none'
  await mount()
  assert.doesNotMatch(page(), /may not be free|Could not load your calendars/u)
  assert.equal(emptyClaim(), true)
})

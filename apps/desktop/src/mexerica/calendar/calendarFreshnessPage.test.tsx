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
const { notifyManager, onlineManager, QueryClientProvider } = await import('@tanstack/react-query')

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
/** While set, the list of accounts does not answer. */
let gate: Promise<void> | undefined
const api: Record<string, unknown> = {
  apiUrlSync: () => 'https://server.test',
  agentListTriggers: async () => [],
  mexericaGoogleCalendarList: async () => {
    lists += 1
    if (gate) await gate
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

const listOnly = async () => {
  await act(async () => {
    void queryClient.invalidateQueries({
      queryKey: ['team', 'team-a', 'google-calendar'],
      exact: true,
    })
  })
  await pause()
}
/** Picks a view in the real select. */
const view = async (name: 'Month' | 'Week' | 'Day') => {
  const select = dom.document.querySelector<HTMLElement>('[role="combobox"]') as HTMLElement

  await act(async () => {
    select.focus()
    select.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }) as unknown as Event,
    )
    select.click()
  })
  await pause()
  const option = [...dom.document.querySelectorAll('[role="option"]')].find(
    (node) => node.textContent === name,
  ) as unknown as HTMLElement

  await act(async () => {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'])
      option.dispatchEvent(new dom.MouseEvent(type, { bubbles: true }) as unknown as Event)
    option.click()
  })
  await pause()
}
const retryButton = () =>
  [...dom.document.querySelectorAll('button')].find(
    (node) => node.textContent === 'Try again',
  ) as unknown as HTMLButtonElement
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

afterEach(async () => {
  await unmount?.()
  unmount = undefined
  await queryClient.cancelQueries()
  queryClient.clear()
  asked.length = 0
  lists = 0
  listing = 'ok'
  gate = undefined
  onlineManager.setOnline(true)
  dom.localStorage.setItem('mexerica.automationCalendar.filtersHidden', '0')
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
  await press('ArrowRight')
  await answer({
    events: [event('Haircut', 'ana', 7), event('Review', 'work', 7)],
    sources: good().sources,
  })
  accounts = [accounts[1]!]
  await listOnly()
  assert.doesNotMatch(page(), /Haircut|Home/u)
  assert.match(page(), /Review/u)

  // Back to the first window, which was kept: nothing of the account is left there either.
  await press('ArrowLeft')
  assert.match(page(), /Planning/u)
  assert.doesNotMatch(page(), /Dentist|Home/u)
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

test('until the list of calendars answers, the grid is being read, not free', async () => {
  let go = () => {}

  gate = new Promise((resolve) => {
    go = resolve
  })
  await mount()
  assert.equal(reading(), true)
  assert.equal(emptyClaim(), false)

  await act(async () => go())
  await pause()
  await answer(good())
  assert.equal(reading(), false)
})

test('without a connection and with no list, it says the calendars could not load', async () => {
  await mount()
  await answer(good())
  await unmount!()
  queryClient.removeQueries({ queryKey: ['team', 'team-a', 'google-calendar'] })
  onlineManager.setOnline(false)
  await mount()
  assert.match(page(), /Could not load your calendars/u)
  assert.equal(emptyClaim(), false)
})

test('an answer on its way never brings back a removed account', async () => {
  await mount()
  accounts = [accounts[1]!]
  await listOnly()
  await answer(good())
  assert.doesNotMatch(page(), /Dentist|Home/u)
  assert.match(page(), /Planning/u)
})

test('a just connected account appears once the list has it, asked for once', async () => {
  await mount()
  await answer(good())
  await press('ArrowRight')
  accounts = [...accounts, account('new', 'School')]
  const before = lists

  await answer({
    events: [event('Lesson', 'new', 7)],
    sources: [...good().sources, { ...source('new'), name: 'School' }],
  })
  await pause()
  assert.match(page(), /Lesson/u)
  assert.equal(lists, before + 1)
})

for (const change of ['removed', 'reconnect'] as const)
  test(`changing the view shows nothing of an account that was ${change}`, async () => {
    await mount()
    await view('Month')
    await answer(good())
    assert.match(page(), /Dentist/u)
    await view('Day')
    assert.match(page(), /Dentist/u, 'the month is on screen while the day is read')
    accounts =
      change === 'removed' ? [accounts[1]!] : [{ ...accounts[0]!, status: change }, accounts[1]!]
    await listOnly()
    assert.doesNotMatch(page(), /Dentist/u)
    assert.match(page(), /Planning/u)
  })

test('month, day and a closed sidebar warn all the same', async () => {
  dom.localStorage.setItem('mexerica.automationCalendar.filtersHidden', '1')
  await mount()
  const partial = { events: [], sources: [source('ana', 'partial'), source('work')] }

  await answer(partial)
  for (const name of ['Month', 'Day'] as const) {
    await view(name)
    await answer(partial)
    assert.match(notice(), /Not fully read: Home\./u, name)
    assert.equal(emptyClaim(), false, name)
  }
})

/** An answer that arrived `minutes` ago by this computer's clock. */
const answeredAgo = async (minutes: number, value: GoogleCalendarEvents) => {
  const real = Date.now

  Date.now = () => real() - minutes * 60_000
  try {
    await answer(value)
  } finally {
    Date.now = real
  }
}
const nothing = () => ({ events: [], sources: [source('ana'), source('work')] })

test('an answer more than ten minutes old is out of date while it is read again', async () => {
  await mount()
  await answeredAgo(9, nothing())
  await readAgain()
  assert.equal(notice(), '', 'the usual refresh does not warn')
  await answeredAgo(11, nothing())
  await readAgain()
  assert.match(notice(), /Not fully read: Home and Office\./u)
  assert.match(page(), /Not updated · last read/u)
  assert.equal(emptyClaim(), false)
  await answer(nothing())
  assert.equal(notice(), '')
})

test('a server clock behind this one brings no lasting warning', async () => {
  await mount()
  await answer({
    events: [],
    sources: [source('ana', 'complete', { readAt: hoursAgo(3) }), source('work')],
  })
  assert.equal(notice(), '')
  assert.match(page(), /Updated 3 hr\. ago/u)
})

test('Try again keeps its place and the focus until the answer', async () => {
  await mount()
  await answer(Object.assign(new Error('x'), { message: 'request timed out' }))
  const button = retryButton()

  button.focus()
  await act(async () => button.click())
  await pause()
  assert.equal(button.isConnected, true)
  assert.equal(button.getAttribute('aria-disabled'), 'true')
  assert.equal(dom.document.activeElement as unknown, button)

  await answer(good())
  await pause()
  assert.equal(button.isConnected, false)
  assert.equal(dom.document.activeElement?.tagName, 'H2')
})

const withNew = (others: GoogleCalendarEvents['events'] = []) => ({
  events: [...others, event('Lesson', 'new', 7)],
  sources: [source('ana'), source('work'), { ...source('new'), name: 'School' }],
})

test('a calendar the list does not have yet is never taken for free time', async () => {
  await mount()
  await answer(good())
  await press('ArrowRight')
  let go = () => {}

  gate = new Promise((resolve) => {
    go = resolve
  })
  await answer(withNew())
  assert.doesNotMatch(page(), /Lesson/u)
  assert.equal(reading(), true)
  assert.equal(emptyClaim(), false)

  listing = 'fails'
  await act(async () => go())
  await pause()
  assert.match(page(), /Could not load your calendars/u)
  assert.equal(emptyClaim(), false)

  gate = undefined
  listing = 'ok'
  accounts = [...accounts, account('new', 'School')]
  await click('Try again')
  await pause()
  assert.match(page(), /Lesson/u)
  assert.doesNotMatch(page(), /Could not load your calendars/u)
})

test('a removed account still in an answer is asked about once more', async () => {
  await mount()
  accounts = [accounts[1]!]
  await listOnly()
  await answer(good())
  assert.doesNotMatch(page(), /Dentist/u)
  assert.equal(asked.length, 2)

  // The answer keeps naming it: the line stays, and nothing loops.
  await answer(good())
  await pause()
  assert.equal(asked.length, 2)
  assert.equal(reading(), true)
  await readAgain()
  await answer(workOnly)
  assert.equal(reading(), false)
})

test('Try again’s warning stays with the period it was asked on', async () => {
  await mount()
  await answer({ events: [], sources: [source('ana', 'partial'), source('work')] })
  await click('Try again')
  await press('ArrowRight')
  await answer(good())
  assert.equal(notice(), '')
  assert.equal(retryButton(), undefined)
})

test('an account read while the list says to reconnect has the list read again, once', async () => {
  accounts = [{ ...accounts[0]!, status: 'reconnect' }, accounts[1]!]
  await mount()
  const before = lists

  // Signed in again somewhere else.
  accounts = [account('ana', 'Home'), accounts[1]!]
  await answer(good())
  await pause()
  assert.equal(lists, before + 1)
  assert.equal(asked.length, 1)
  assert.match(page(), /Dentist/u)
  assert.doesNotMatch(page(), /Connect again/u)
})

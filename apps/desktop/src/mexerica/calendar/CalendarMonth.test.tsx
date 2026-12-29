import assert from 'node:assert/strict'

import { afterAll, afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentTrigger } from '../../api/agent-trigger-types'
import type { CalendarEvent } from './calendarData'
import type { GoogleOccurrence } from './calendarGoogle'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
const originalGlobals = new Map<string, PropertyDescriptor | undefined>()

for (const [key, value] of Object.entries(browser)) {
  originalGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}
dom.localStorage.setItem('nuphos.locale', 'en')

afterAll(async () => {
  try {
    await dom.happyDOM.close()
  } finally {
    for (const [key, descriptor] of originalGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})

const { createRoot } = await import('react-dom/client')
const { dayKey } = await import('../../views/triggers/calendar/model')
const { CalendarMonth } = await import('./CalendarMonth')

const at = (hour: number) => new Date(2026, 11, 28, hour)
const date = at(0)
const now = at(10)
const trigger = { id: 'stock', name: 'Stock' } as AgentTrigger
const scheduled = Array.from({ length: 8 }, (_, index): CalendarEvent => ({
  key: `stock:${index}`,
  trigger,
  start: at(11 + index),
  status: 'scheduled',
  color: 'shop',
}))
const failure: CalendarEvent = {
  key: 'failure',
  trigger,
  start: at(10),
  status: 'missed',
  color: 'shop',
}
const interview = {
  key: 'interview',
  start: at(15),
  google: { title: 'Interview', calendarName: 'Calendar' },
  status: 'scheduled',
  color: 'calendar',
} as GoogleOccurrence

const box = dom.document.createElement('div')

dom.document.body.append(box)
const button = (label: RegExp) =>
  [...box.querySelectorAll('button')].find((element) =>
    label.test(element.getAttribute('aria-label') ?? ''),
  )
const openedDays: Date[] = []
const openedEvents: string[] = []
let root: ReturnType<typeof createRoot> | undefined

async function show(rows: CalendarEvent[]) {
  root ??= createRoot(box as unknown as HTMLElement)
  await act(async () =>
    root?.render(
      <CalendarMonth
        days={[date]}
        day={date}
        now={now}
        events={new Map([[dayKey(date), rows]])}
        botName={(event) => ('trigger' in event ? 'Shop assistant' : undefined)}
        openDay={(entry) => openedDays.push(entry)}
        openOccurrence={(key) => openedEvents.push(key)}
      />,
    ),
  )
}

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  openedDays.length = 0
  openedEvents.length = 0
})

test('shows three distinct lines and opens the day or occurrence from the appropriate button', async () => {
  await show([failure, ...scheduled.slice(0, 4), interview, ...scheduled.slice(4)])
  const group = button(/^Stock · Shop assistant · .+ · 8 times · Open day view$/)
  const day = button(/Occurrences: 10$/)

  assert.ok(group)
  assert.ok(day)
  assert.equal(box.querySelectorAll('li').length, 3)
  assert.equal(button(/^Show more/), undefined)
  assert.equal(day.querySelector('span[aria-hidden]')?.children.length, 3)
  await act(async () => {
    group.click()
    button(/Stock .*Missed run/)?.click()
    button(/Interview/)?.click()
  })
  assert.deepEqual(openedDays, [date])
  assert.deepEqual(openedEvents, ['failure', 'interview'])

  await show(scheduled.slice(0, 3))
  assert.equal(box.querySelectorAll('li').length, 3)
  assert.equal(button(/Open day view/), undefined)
})

test('overflow sums hidden schedules, while compact dots count presentation lines', async () => {
  const early = { ...failure, key: 'started', start: at(9), status: 'started' } as const

  await show([early, failure, ...scheduled, interview])
  const more = button(/^Show more .*Occurrences: 9$/)

  assert.equal(more?.textContent, '+9 more')
  assert.equal(button(/Occurrences: 11$/)?.querySelector('span[aria-hidden]')?.textContent, '')
  await act(async () => more?.click())
  assert.deepEqual(openedDays, [date])

  const late = { ...interview, key: 'meeting', start: at(19) }

  await show([early, failure, ...scheduled, interview, late])
  assert.equal(button(/Occurrences: 12$/)?.querySelector('span[aria-hidden]')?.textContent, '+')
})

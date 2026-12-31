import assert from 'node:assert/strict'

import { afterAll, afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentTrigger } from '../../api/agent-trigger-types'
import type { CalendarEvent } from './calendarData'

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

const size = { width: 1000 }

await mock.module('../../grafana/useElementSize', () => {
  const ref = { current: null }

  return { useElementSize: () => ({ ref, width: size.width, height: 600 }) }
})

const { createRoot } = await import('react-dom/client')
const { dayKey } = await import('../../views/triggers/calendar/model')
const { calendarDays } = await import('./calendarPeriod')
const { CalendarTimeGrid } = await import('./CalendarTimeGrid')

const week = calendarDays('week', new Date(2026, 11, 30))
const now = new Date(2026, 11, 30, 10)
const trigger = { id: 'stock', name: 'Stock' } as AgentTrigger
const events = new Map(
  week.map((date, index): [string, CalendarEvent[]] => [
    dayKey(date),
    [
      {
        key: `stock:${String(index)}`,
        trigger,
        // Each day starts at its own hour, so a grid built from the visible days alone would move.
        start: new Date(2026, date.getMonth(), date.getDate(), 6 + index * 2),
        status: 'scheduled',
        color: 'shop',
      },
    ],
  ]),
)
let root: ReturnType<typeof createRoot> | undefined
let opened: Date | undefined
const host = document.createElement('div')

document.body.append(host)

async function render(width: number, day = week[3], days = week) {
  size.width = width
  root ??= createRoot(host)
  await act(async () =>
    root!.render(
      <CalendarTimeGrid
        days={days}
        day={day}
        now={now}
        events={events}
        icon={() => <i data-icon />}
        botName={() => 'Shop assistant'}
        selectDay={() => {}}
        openDay={(date) => {
          opened = date
        }}
        openOccurrence={() => {}}
        pickSlot={() => {}}
      />,
    ),
  )
}

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  opened = undefined
})

const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)]
const columns = () => all('[role="list"]').length
const slotColumns = () => host.querySelector('[role="group"]')!.children.length
const selector = () => all('button[aria-pressed]')
const headers = () => all('button[aria-label$="Open day view"]')

test('a partial week keeps the seven-day selector and heads only the visible columns', async () => {
  for (const [width, count] of [
    [392, 3],
    [504, 4],
    [616, 5],
    [719, 5],
  ]) {
    await render(width)
    assert.equal(columns(), count, `${String(width)}px`)
    assert.equal(slotColumns(), count)
    assert.equal(selector().length, 7)
    assert.equal(headers().length, count)
  }
  await act(async () => headers()[0].click())
  assert.equal(opened?.getDate(), week[1].getDate())
})

test('seven days from 720px up and one day when fewer than three fit', async () => {
  await render(720)
  assert.equal(columns(), 7)
  assert.equal(selector().length, 0)
  assert.equal(headers().length, 0)
  await render(391)
  assert.equal(columns(), 1)
  assert.equal(slotColumns(), 1)
  assert.equal(selector().length, 7)
  assert.equal(headers().length, 0)
})

test('the window follows the chosen day to the ends of the week', async () => {
  const labels = () => all('[role="list"]').map((list) => list.getAttribute('aria-label')!)

  await render(392, week[0])
  assert.match(labels()[0], /27/)
  await render(392, week[6])
  assert.match(labels()[2], /2\b/)
})

test('resizing keeps the scroll position and the hours in place', async () => {
  await render(1000)
  const scroller = host.firstElementChild as HTMLElement
  const hours = () => all('[aria-hidden] > span.absolute').map((hour) => hour.textContent)
  const wide = hours()

  scroller.scrollTop = 123
  for (const width of [392, 300, 616, 900]) {
    await render(width)
    assert.equal(scroller.scrollTop, 123, `${String(width)}px`)
    assert.deepEqual(hours(), wide)
  }
  assert.match(scroller.className, /scrollbar-gutter:stable/)
})

test('a partial week drops the source square so titles get its room', async () => {
  const blocks = () => all('[role="listitem"] > button')

  for (const [width, icons] of [
    [391, 1],
    [392, 0],
    [719, 0],
    [720, 7],
  ]) {
    await render(width)
    assert.equal(all('[data-icon]').length, icons, `${String(width)}px`)
    for (const block of blocks()) {
      assert.ok(block.getAttribute('aria-label')!.includes('Stock'))
      assert.equal(block.getAttribute('title'), block.getAttribute('aria-label'))
      assert.ok(block.querySelector('span.absolute'), 'the source colour bar stays')
      assert.ok(block.querySelector('time'))
    }
  }
})

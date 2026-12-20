import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ClockFormat, ClockSettings } from '../../../shared/mexerica/clock-format'
import type { AppSelectOption } from '../../components/ui/select'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  localStorage: { getItem: () => 'en', setItem: () => undefined },
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    value: string
    options: AppSelectOption[]
    ariaLabel: string
    onValueChange: (value: string) => void
  }) => (
    <select
      aria-label={props.ariaLabel}
      value={props.value}
      onChange={(event) => props.onValueChange(event.target.value)}
    >
      {props.options.map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  ),
}))
const errors: string[] = []

mock.module('../../components/ui/toast', () => ({
  toast: { error: (message: string) => errors.push(message) },
}))

let saved: ClockSettings = { format: 'system', system: 'h23' }
let fail = false
let pendingGet: ((settings: ClockSettings) => void) | null = null
const writes: ClockFormat[] = []
const listeners = new Set<(format: ClockFormat) => void>()
const broadcast = (format: ClockFormat) => {
  for (const listener of listeners) listener(format)
}

Object.assign(dom, {
  api: {
    clock: {
      get: () =>
        pendingGet === null
          ? Promise.resolve(saved)
          : new Promise<ClockSettings>((resolve) => {
              pendingGet = resolve
            }),
      set: async (format: ClockFormat) => {
        if (fail) throw new Error('ipc failed')
        writes.push(format)
        saved = { ...saved, format }
        broadcast(format)
      },
      subscribe: (listener: (format: ClockFormat) => void) => {
        listeners.add(listener)

        return () => listeners.delete(listener)
      },
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { startClockPreference } = await import('../clock-format/preference')
const { TimeFormatPreference } = await import('./TimeFormatPreference')

let stop: (() => void) | undefined
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  stop?.()
  dom.document.body.innerHTML = ''
  saved = { format: 'system', system: 'h23' }
  fail = false
  pendingGet = null
  writes.length = 0
  errors.length = 0
})

async function mount() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => {
    stop = startClockPreference('en-US')
  })
  await act(async () => root?.render(<TimeFormatPreference />))

  return container.querySelector('select') as unknown as HTMLSelectElement
}

async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value
    select.dispatchEvent(new dom.Event('change', { bubbles: true }) as unknown as Event)
  })
}

test('lists System, 12-hour and 24-hour with a local example and starts on System', async () => {
  const select = await mount()
  const labels = [...select.options].map((option) => option.textContent)

  assert.equal(dom.document.querySelector('legend')?.textContent, 'Time format')
  assert.equal(select.getAttribute('aria-label'), 'Time format')
  assert.equal(select.value, 'system')
  assert.deepEqual(
    [...select.options].map((option) => option.value),
    ['system', '12h', '24h'],
  )
  assert.equal(labels[0], 'System (14:30)')
  assert.match(labels[1] ?? '', /^12-hour \(2:30\sPM\)$/)
  assert.equal(labels[2], '24-hour (14:30)')
  assert.ok(dom.document.body.textContent?.includes('Your time zone and scheduled times stay'))
})

test('saving a format updates the picker, and an invalid value is never sent', async () => {
  const select = await mount()

  await choose(select, '12h')
  assert.deepEqual(writes, ['12h'])
  assert.equal(select.value, '12h')
  await choose(select, 'twelve')
  assert.deepEqual(writes, ['12h'])
})

test('a failed save shows an error and keeps the previous choice', async () => {
  const select = await mount()

  fail = true
  await choose(select, '24h')
  assert.deepEqual(errors, ['Could not change the time format.'])
  assert.deepEqual(writes, [])
  assert.equal(select.value, 'system')
})

test('a change made in another window wins over an older read that arrives later', async () => {
  pendingGet = () => undefined
  const select = await mount()
  const stale = pendingGet as (settings: ClockSettings) => void

  await act(async () => broadcast('24h'))
  assert.equal(select.value, '24h')
  await act(async () => stale({ format: 'system', system: 'h12' }))
  assert.equal(select.value, '24h')
  assert.match(select.options[0]?.textContent ?? '', /2:30\sPM/)
})

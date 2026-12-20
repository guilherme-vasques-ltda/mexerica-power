import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AppSelectOption } from '../../components/ui/select'
import type { ReactNode } from 'react'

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

mock.module('../../components/Modal', () => ({
  Modal: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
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

const listeners = new Set<(format: '12h' | '24h' | 'system') => void>()

Object.assign(dom, {
  api: {
    clock: {
      get: async () => ({ format: '12h', system: 'h23' }),
      set: () => Promise.resolve(),
      subscribe: (listener: (format: '12h' | '24h' | 'system') => void) => {
        listeners.add(listener)

        return () => listeners.delete(listener)
      },
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { startClockPreference } = await import('../clock-format/preference')
const { datetimeLocalValue } = await import('./snooze')
const { SnoozeUntilDialog } = await import('./SnoozeUntilDialog')

const change = (element: Element, value: string) => {
  const field = element as unknown as HTMLInputElement
  const prototype = Object.getPrototypeOf(field) as object

  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, value)
  field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  field.dispatchEvent(new dom.Event('change', { bubbles: true }) as unknown as Event)
}

test('the time list follows the clock format and the snooze keeps the chosen local instant', async () => {
  const sent: Date[] = []
  const container = dom.document.createElement('div')
  const day = new Date()

  day.setDate(day.getDate() + 2)
  const date = datetimeLocalValue(day).slice(0, 10)

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  let stop: (() => void) | undefined

  await act(async () => {
    stop = startClockPreference('en-US')
  })
  await act(async () =>
    root.render(
      <SnoozeUntilDialog onSnooze={(until) => sent.push(until)} onClose={() => undefined} />,
    ),
  )
  const hour = container.querySelector('select[aria-label="Hour"]') as unknown as HTMLSelectElement
  const minute = container.querySelector(
    'select[aria-label="Minute"]',
  ) as unknown as HTMLSelectElement
  const submit = container.querySelector('button[type="submit"]') as unknown as HTMLButtonElement
  const snoozeAt = async (h: string, m: string) => {
    await act(async () => change(hour as unknown as Element, h))
    await act(async () => change(minute as unknown as Element, m))
    await act(async () => submit.click())
  }

  assert.equal(submit.disabled, true)
  assert.match(hour.selectedOptions[0]?.textContent ?? '', /^9\sAM$/)
  assert.equal(minute.value, '00')
  assert.match(hour.options[0]?.textContent ?? '', /^12\sAM$/)
  await act(async () => listeners.forEach((listener) => listener('24h')))
  assert.equal(hour.selectedOptions[0]?.textContent, '09')
  assert.equal(hour.options[0]?.textContent, '00')
  await act(async () => change(container.querySelector('input[type="date"]') as Element, date))
  assert.equal(submit.disabled, false)
  await snoozeAt('14', '37')
  await snoozeAt('00', '01')
  assert.deepEqual(
    sent.map((until) => datetimeLocalValue(until)),
    [`${date}T14:37`, `${date}T00:01`],
  )
  await act(async () => root.unmount())
  stop?.()
})

test('a past date shows the problem instead of snoozing', async () => {
  const sent: Date[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(
      <SnoozeUntilDialog onSnooze={(until) => sent.push(until)} onClose={() => undefined} />,
    ),
  )
  await act(async () =>
    change(container.querySelector('input[type="date"]') as Element, '2020-01-01'),
  )
  await act(async () => (container.querySelector('button[type="submit"]') as HTMLElement).click())
  assert.deepEqual(sent, [])
  assert.equal(
    container.querySelector('[role="alert"]')?.textContent,
    'Choose a date in the future, up to one year ahead.',
  )
  await act(async () => root.unmount())
})

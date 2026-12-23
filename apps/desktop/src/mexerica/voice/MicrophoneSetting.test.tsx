import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window({ url: 'https://app.example.test' })
let inputs: { kind: string; deviceId: string; label: string }[] = []
let readList: () => Promise<unknown> = async () => inputs
let opened = 0
let stopped = 0
let refuse = false
const changes = new Set<() => void>()
const errors: string[] = []

Object.defineProperty(dom.navigator, 'mediaDevices', {
  configurable: true,
  value: {
    enumerateDevices: () => readList(),
    getUserMedia: async () => {
      opened += 1
      if (refuse) throw Object.assign(new Error('denied'), { name: 'NotAllowedError' })

      return {
        getTracks: () => [
          {
            stop: () => {
              stopped += 1
            },
          },
        ],
      }
    },
    addEventListener: (_type: string, run: () => void) => changes.add(run),
    removeEventListener: (_type: string, run: () => void) => changes.delete(run),
  },
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../components/ui/toast', () => ({
  toast: { error: (title: string) => errors.push(title) },
}))
mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    value: string
    options: { value: string; label: string }[]
    ariaLabel: string
    onValueChange: (value: string) => void
  }) => (
    <select
      aria-label={props.ariaLabel}
      value={props.value}
      onChange={(event) => props.onValueChange(event.target.value)}
    >
      {props.options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}))

const { createRoot } = await import('react-dom/client')
const { MicrophoneSetting } = await import('./MicrophoneSetting')
const { MICROPHONE_KEY, readMicrophone } = await import('./microphone')
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot> | undefined

dom.document.body.append(container)

const headset = { kind: 'audioinput', deviceId: 'usb-1', label: 'Headset' }
const built = { kind: 'audioinput', deviceId: 'in-1', label: 'Built-in' }
const text = () => container.textContent ?? ''
const select = () => container.querySelector('select')!
const options = () => [...container.querySelectorAll('option')].map((option) => option.textContent)
const click = (label: string) =>
  act(async () =>
    [...container.querySelectorAll('button')].find((item) => item.textContent === label)!.click(),
  )

async function open() {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root?.render(<MicrophoneSetting />))
}
async function plug(next: typeof inputs) {
  inputs = next
  await act(async () => {
    for (const run of changes) run()
  })
}
async function choose(value: string) {
  await act(async () => {
    select().value = value
    select().dispatchEvent(new dom.Event('change', { bubbles: true }))
  })
}

afterEach(async () => {
  await act(async () => root?.unmount())
  assert.equal(changes.size, 0)
  dom.localStorage.clear()
  inputs = []
  readList = async () => inputs
  opened = 0
  stopped = 0
  refuse = false
  errors.length = 0
})

test('opening the screen lists the microphones and never turns one on', async () => {
  inputs = [{ ...headset, deviceId: 'default', label: 'Default - Headset' }, headset, built]
  await open()
  assert.deepEqual(options(), ['System default', 'Headset', 'Built-in'])
  assert.equal(select().value, 'system')
  assert.equal(opened, 0)
})

test('a choice is saved on this computer, and the system default takes it back', async () => {
  inputs = [headset, built]
  await open()
  await choose('usb-1')
  assert.deepEqual(readMicrophone(), { id: 'usb-1', label: 'Headset' })
  assert.equal(select().value, 'usb-1')
  await choose('system')
  assert.equal(readMicrophone(), null)
})

test('the chosen microphone reads as not connected while it is away, and recovers when it is back', async () => {
  inputs = [headset, built]
  await open()
  await choose('usb-1')
  await plug([built])
  assert.equal(select().value, 'usb-1')
  assert.ok(options().includes('Headset (not connected)'))
  assert.match(container.querySelector('[role="status"]')?.textContent ?? '', /^Not connected\./)
  await plug([headset, built])
  assert.ok(!text().includes('not connected'))
  assert.deepEqual(readMicrophone(), { id: 'usb-1', label: 'Headset' })
})

test('hidden names never claim the choice is away; showing them opens the microphone once and lets it go', async () => {
  dom.localStorage.setItem(MICROPHONE_KEY, JSON.stringify({ id: 'usb-1', label: 'Headset' }))
  inputs = [{ kind: 'audioinput', deviceId: '', label: '' }]
  await open()
  assert.deepEqual(options(), ['System default', 'Headset'])
  assert.equal(container.querySelector('[role="status"]'), null)
  refuse = true
  await click('Show names')
  assert.deepEqual(errors, ['Could not show the names'])
  refuse = false
  inputs = [headset, built]
  await click('Show names')
  assert.deepEqual([opened, stopped], [2, 1])
  assert.deepEqual(options(), ['System default', 'Headset', 'Built-in'])
  assert.ok(!text().includes('Show names'))
})

test('a failed read says so and can be tried again; no microphone is told apart', async () => {
  readList = () => Promise.reject(new Error('busy'))
  await open()
  assert.match(text(), /Could not read the microphones\./)
  readList = async () => []
  await click('Try again')
  assert.doesNotMatch(text(), /Could not read/)
  assert.match(text(), /No microphone was found\./)
})

test('only the newest read counts when two arrive out of order', async () => {
  await open()
  const slow = Promise.withResolvers<unknown>()

  readList = () => slow.promise
  await plug([])
  readList = async () => [headset, built]
  await plug([])
  await act(async () => slow.resolve([built]))
  assert.deepEqual(options(), ['System default', 'Headset', 'Built-in'])
})

test('a choice made in another window shows here', async () => {
  inputs = [headset, built]
  await open()
  dom.localStorage.setItem(MICROPHONE_KEY, JSON.stringify({ id: 'in-1', label: 'Built-in' }))
  await act(async () => {
    dom.dispatchEvent(new dom.StorageEvent('storage', { key: MICROPHONE_KEY }))
  })
  assert.equal(select().value, 'in-1')
})

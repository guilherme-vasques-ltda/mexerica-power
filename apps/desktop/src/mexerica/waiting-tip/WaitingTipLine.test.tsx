import assert from 'node:assert/strict'

import { afterEach, beforeEach, jest, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const name of Object.getOwnPropertyNames(dom))
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })

const errors: string[] = []

mock.module('../../components/ui/toast', () => ({
  toast: { error: (title: string) => errors.push(title) },
}))

const { TIP_DELAY_MS, WaitingTipLine } = await import('./WaitingTipLine')
const { DISMISSED_TIPS_KEY, setWaitingTipsEnabled } = await import('./preference')
const { setActivityDetailLevel } = await import('../activity-detail/preference')
const { createRoot } = await import('react-dom/client')

type Props = Parameters<typeof WaitingTipLine>[0]

let turn = 0
let root: ReturnType<typeof createRoot> | undefined
const host = () => dom.document.body.querySelector('div')!
const shown = () => host().querySelector('[data-waiting-tip]')
const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms))

async function show(props: Partial<Props> = {}) {
  if (!root) {
    const container = dom.document.createElement('div')

    dom.document.body.append(container)
    root = createRoot(container as unknown as HTMLElement)
  }
  const all: Props = { turnKey: `turn-${turn}`, waiting: true, available: ['copy'], ...props }

  await act(async () => root!.render(createElement(WaitingTipLine, all)))
}

async function leave() {
  await act(async () => root?.unmount())
  root = undefined
  dom.document.body.innerHTML = ''
}

beforeEach(() => {
  jest.useFakeTimers()
  turn += 1
  errors.length = 0
  dom.localStorage.clear()
  setWaitingTipsEnabled(true)
  setActivityDetailLevel('everything')
})

afterEach(async () => {
  await leave()
  jest.useRealTimers()
})

test('nothing shows before ten seconds, then one tip that leaves with the wait', async () => {
  await show()
  await wait(TIP_DELAY_MS - 1)
  assert.equal(shown(), null)
  await wait(1)
  assert.equal(shown()?.getAttribute('data-waiting-tip'), 'copy')
  assert.ok(shown()?.textContent?.includes('Copy response'))
  await show({ waiting: false })
  assert.equal(shown(), null)
  // The same conversation waiting again starts its ten seconds over.
  await show()
  assert.equal(shown(), null)
})

test('leaving the conversation and coming back shows the same tip at once', async () => {
  const props: Partial<Props> = { available: ['copy', 'undo', 'reply', 'quote'] }

  await show(props)
  await wait(TIP_DELAY_MS)
  const first = shown()?.getAttribute('data-waiting-tip')

  assert.ok(first)
  await leave()
  await show(props)
  await wait(1)
  assert.equal(shown()?.getAttribute('data-waiting-tip'), first)
})

test('a closed tip stays closed, and no other takes its place', async () => {
  await show({ available: ['copy', 'undo'] })
  await wait(TIP_DELAY_MS)
  const closed = shown()!.getAttribute('data-waiting-tip')!
  const close = shown()!.querySelector('button')!

  assert.equal(close.getAttribute('aria-label'), 'Close tip')
  assert.notEqual(close.getAttribute('tabindex'), '-1')
  await act(async () => close.click())
  assert.equal(shown(), null)
  assert.deepEqual(JSON.parse(dom.localStorage.getItem(DISMISSED_TIPS_KEY)!), [closed])
  turn += 1
  await show({ available: [closed as 'copy'] })
  await wait(TIP_DELAY_MS)
  assert.equal(shown(), null)
})

test('a tip that could not be closed stays and says so', async () => {
  await show()
  await wait(TIP_DELAY_MS)
  // happy-dom's storage keeps an assigned `setItem` as an item, so the whole store stands in.
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
    },
  })
  try {
    await act(async () => shown()!.querySelector('button')!.click())
    assert.ok(shown())
    assert.deepEqual(errors, ['Could not close the tip'])
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: dom.localStorage,
    })
  }
})

test('zen mode and the switch turned off show no tip', async () => {
  await show()
  await wait(TIP_DELAY_MS)
  await act(async () => setActivityDetailLevel('zen'))
  assert.equal(shown(), null)
  await act(async () => setActivityDetailLevel('everything'))
  assert.ok(shown())
  await act(async () => setWaitingTipsEnabled(false))
  assert.equal(host().innerHTML, '')
})

test('another notice takes its place without starting the count over', async () => {
  await show()
  await wait(TIP_DELAY_MS)
  await show({ replaced: true })
  assert.equal(shown(), null)
  await show({ replaced: false })
  assert.equal(shown()?.getAttribute('data-waiting-tip'), 'copy')
})

test('a screen reader is not told about a tip', async () => {
  await show()
  await wait(TIP_DELAY_MS)
  assert.equal(host().querySelector('[aria-live], [role="status"], [role="alert"]'), null)
})

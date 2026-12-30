import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { SeenMessage } from './rule'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { setWhereYouLeftOff } = await import('./preference')
const { useWhereYouLeftOff } = await import('./useWhereYouLeftOff')
const { WhereYouLeftOffCard } = await import('./WhereYouLeftOffCard')
const { WhereYouLeftOffPreference } = await import('../settings/WhereYouLeftOffPreference')

const MINUTE = 60_000
const realNow = Date.now
let clock = 0
let focused = true
let page: HTMLElement
let root: ReturnType<typeof createRoot>
const jumps: string[] = []

const message = (id: string, mine = false): SeenMessage => ({
  id,
  at: clock,
  mine,
  text: mine ? 'Close November' : '',
})

type Props = Partial<Parameters<typeof useWhereYouLeftOff>[0]>

function Host(props: Props) {
  const back = useWhereYouLeftOff({
    userId: 'u1',
    sessionId: 's1',
    visible: true,
    messages: [],
    hasEarlier: false,
    asks: [],
    busy: false,
    unavailable: false,
    ...props,
  })

  return back
    ? createElement(WhereYouLeftOffCard, {
        brief: back.brief,
        replies: true,
        onFirstFresh: () => jumps.push('first'),
        onAsk: () => jumps.push('ask'),
        onDismiss: back.dismiss,
      })
    : null
}

const show = (props: Props) => act(() => root.render(createElement(Host, props)))
const card = () => page.querySelector('section')
const button = (name: string) =>
  [...page.querySelectorAll('button')].find(
    (item) => item.textContent === name || item.getAttribute('aria-label') === name,
  )!
const focus = (on: boolean) =>
  act(() => {
    focused = on
    dom.dispatchEvent(new dom.Event(on ? 'focus' : 'blur'))
  })

beforeEach(() => {
  clock = 1_800_000_000_000
  Date.now = () => clock
  focused = true
  Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => focused })
  dom.localStorage.clear()
  setWhereYouLeftOff(true)
  jumps.length = 0
  page = document.createElement('div')
  document.body.append(page)
  root = createRoot(page)
})

afterEach(async () => {
  await act(() => root.unmount())
  page.remove()
  Date.now = realNow
})

/** Asks, leaves, and a reply arrives while away. Returns what the conversation holds then. */
async function leaveAndReply() {
  const first = [message('q', true), message('a1')]

  await show({ messages: first })
  assert.equal(card(), null, 'a first visit says nothing')
  clock += MINUTE
  await focus(false)
  clock += MINUTE
  const messages = [...first, message('a2')]

  await show({ messages })

  return messages
}

test('back after 30 minutes with a new reply: the card says it and keeps the focus alone', async () => {
  const messages = await leaveAndReply()

  clock += 29 * MINUTE
  const active = document.activeElement

  await focus(true)
  assert.equal(document.activeElement, active)
  assert.equal(card()?.getAttribute('aria-label'), 'Where you left off')
  assert.ok(card()?.textContent?.includes('Close November'))
  assert.ok(card()?.textContent?.includes('1 new reply'))
  assert.ok(!card()?.textContent?.includes('Needs you'))
  await act(() => button('Go to the first one').click())
  assert.deepEqual(jumps, ['first'])

  // A moment in another window does not take it away.
  await focus(false)
  await focus(true)
  assert.ok(card())
  await show({ messages, busy: true })
  assert.equal(card(), null, 'a turn starting takes it away')
  await show({ messages })
  assert.equal(card(), null, 'and it does not come back')
})

test('back sooner, or with nothing new: nothing', async () => {
  const messages = await leaveAndReply()

  clock += 28 * MINUTE
  await focus(true)
  assert.equal(card(), null)
  await focus(false)
  clock += 60 * MINUTE
  await focus(true)
  assert.equal(card(), null)
  await show({ messages: [...messages, message('q2', true)] })
  assert.equal(card(), null)
})

test('dismissed, it returns only with something new', async () => {
  const messages = await leaveAndReply()

  clock += 40 * MINUTE
  await show({ messages, asks: ['d1'] })
  await focus(true)
  assert.ok(card()?.textContent?.includes('1 question waiting for you'))
  await act(() => button('Show').click())
  assert.deepEqual(jumps, ['ask'])
  await act(() => button('Dismiss').click())
  assert.equal(card(), null)

  await focus(false)
  clock += 40 * MINUTE
  await focus(true)
  assert.equal(card(), null, 'the same question was dismissed')

  await focus(false)
  clock += 40 * MINUTE
  await show({ messages: [...messages, message('a3')], asks: ['d1'] })
  await focus(true)
  assert.ok(card())
})

test('a question answered on another device leaves the card', async () => {
  const messages = await leaveAndReply()

  clock += 40 * MINUTE
  await show({ messages, asks: ['d1'] })
  await focus(true)
  assert.ok(card()?.textContent?.includes('Needs you'))
  await show({ messages, asks: [] })
  assert.ok(card() && !card()?.textContent?.includes('Needs you'))
})

test('a failed or archived conversation, and the switch off, say nothing', async () => {
  const messages = await leaveAndReply()

  clock += 40 * MINUTE
  await show({ messages, unavailable: true })
  await focus(true)
  assert.equal(card(), null)
  await show({ messages })
  assert.ok(card())
  await act(() => setWhereYouLeftOff(false))
  assert.equal(card(), null)
})

test('leaving for another conversation counts, and each keeps its own visit', async () => {
  const first = [message('q', true), message('a1')]

  await show({ messages: first })
  clock += MINUTE
  const other = [message('b1')]

  await show({ sessionId: 's2', messages: other })
  clock += 40 * MINUTE
  await show({ messages: [...first, { ...message('a2'), at: clock - MINUTE }] })
  assert.ok(card()?.textContent?.includes('1 new reply'))
  await show({ sessionId: 's2', messages: other })
  assert.equal(card(), null)
})

test('a reply being written when the person left is new once it is whole', async () => {
  const first = [message('q', true), message('a1')]

  await show({ messages: first, busy: true, writing: true })
  await focus(false)
  clock += 40 * MINUTE
  await show({ messages: first })
  await focus(true)
  assert.ok(card()?.textContent?.includes('1 new reply'))
})

test('another window that read it, and another account, change what is told', async () => {
  const messages = await leaveAndReply()

  clock += 40 * MINUTE
  const { readVisit, saveVisit } = await import('./visits')

  assert.equal(readVisit('u2', 's1'), undefined)
  saveVisit('u1', 's1', { at: clock - MINUTE, last: 'a2' })
  await focus(true)
  assert.equal(card(), null)
  await focus(false)
  await show({ messages, userId: 'u2' })
  await focus(true)
  assert.equal(card(), null)
})

test('the steps name who says they were done', async () => {
  const items = [
    { text: 'Read', status: 'completed' as const },
    { text: 'Write', status: 'pending' as const },
  ]
  const brief = { fresh: ['a'], more: true, asks: 0 }
  const facts = { brief, replies: false, files: 2, onFirstFresh() {}, onAsk() {}, onDismiss() {} }
  const steps = (checked?: { kind: 'file'; at: number }) => ({
    at: clock - 5 * MINUTE,
    items: checked ? [{ ...items[0]!, checked }, items[1]!] : items,
  })

  await act(() => root.render(createElement(WhereYouLeftOffCard, { ...facts, steps: steps() })))
  assert.ok(card()?.textContent?.includes('1+ new messages · 2 files changed'))
  assert.ok(card()?.textContent?.includes('1 of 2 steps done · The Agent says · 5 mins ago'))
  await act(() =>
    root.render(
      createElement(WhereYouLeftOffCard, { ...facts, steps: steps({ kind: 'file', at: clock }) }),
    ),
  )
  assert.ok(card()?.textContent?.includes('The app checked'))
})

test('the Appearance switch starts on and saves the choice on this device', async () => {
  await act(() => root.render(createElement(WhereYouLeftOffPreference)))
  const control = page.querySelector<HTMLElement>('[role="switch"]')!

  assert.equal(control.getAttribute('aria-checked'), 'true')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'false')
  assert.equal(dom.localStorage.getItem('mexerica.whereYouLeftOff.shown'), 'off')
})

test('a private return reminder works without new messages or the return summary', async () => {
  const { reminderStore } = await import('../../../electron/mexerica/return-reminder/store')
  const { setStorageAccount } = await import('../../app/accountStorage.ts')
  const { useReturnReminderCard } = await import('../return-reminder/ReturnReminderCard')
  const scope = { userId: 'u1', teamId: 'team', sessionId: 's1' }
  const account = 'u1@https://one.invalid'
  const directory = mkdtempSync(join(tmpdir(), 'return-reminder-ui-'))
  const store = reminderStore(join(directory, 'notes.json'), () => clock)
  const address = [account, scope.teamId, scope.sessionId] as const

  setStorageAccount(account)
  Object.assign(dom, {
    api: {
      mexericaReturnReminder: async (
        who: string,
        where: typeof scope,
        { action }: { action: string },
      ) => {
        assert.equal(who, account)
        assert.deepEqual(where, scope)
        if (action === 'take' && focused) return store.take(address)
        if (action === 'leave') return store.leave(address)

        return null
      },
    },
  })

  function ReminderHost({ visible }: { visible: boolean }) {
    return useReturnReminderCard(scope, visible)
  }

  const changeFocus = (on: boolean) =>
    act(async () => {
      focused = on
      dom.dispatchEvent(new dom.Event(on ? 'focus' : 'blur'))
      await Promise.resolve()
    })

  try {
    await act(() => {
      setWhereYouLeftOff(false)
      store.save(address, 'Check the shipping quote', null)
      root.render(createElement(ReminderHost, { visible: true }))
    })
    assert.equal(card(), null)
    await changeFocus(false)
    clock += 29 * MINUTE
    await changeFocus(true)
    assert.equal(card(), null)
    await changeFocus(false)
    clock += 30 * MINUTE
    await changeFocus(true)
    assert.match(card()?.textContent ?? '', /Check the shipping quote/)
    await act(() => button('Dismiss').click())
    assert.equal(card(), null)
    await changeFocus(false)
    clock += 30 * MINUTE
    await changeFocus(true)
    assert.equal(card(), null)
  } finally {
    Object.assign(dom, { api: undefined })
    setStorageAccount(null)
    rmSync(directory, { recursive: true, force: true })
  }
})

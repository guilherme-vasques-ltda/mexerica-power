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

mock.module('../chat/checkpoints/useCheckpoints', () => ({
  useTurns: () => [],
  turnsVersion: () => 0,
  filesOf: () => 0,
}))

const { TaskWaitingNotices } = await import('./TaskWaitingNotices')
const { useOfferStopAndSwitch } = await import('./exits')
const { SLOW_START_MS } = await import('./rule')
const { rememberDispatchedDraft } =
  await import('../../components/agent/panel/queuedAutoSend')
const { setActivityDetailLevel } = await import('../activity-detail/preference')
const { createRoot } = await import('react-dom/client')

let turn = 0
let root: ReturnType<typeof createRoot> | undefined
const host = () => dom.document.body.querySelector('div')!
const notice = () => host().querySelector('[data-slow-start]')
const tip = () => host().querySelector('[data-waiting-tip]')
const announced = () => host().querySelector('[role="status"]')!.textContent
const labels = () => [...(notice()?.querySelectorAll('button') ?? [])].map((b) => b.textContent)
const press = (label: string) =>
  act(async () => {
    ;[...notice()!.querySelectorAll('button')].find((b) => b.textContent === label)!.click()
  })
const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms))

type Tab = Parameters<typeof TaskWaitingNotices>[0]['tab']

function tab(extra: object = {}, phase = 'working', sentAgo = 0): Tab {
  const id = `u${turn}`

  rememberDispatchedDraft(`stream-${turn}`, { id, text: 'hi', filePaths: [] })

  return {
    sessionId: `task-${turn}`,
    streaming: true,
    streamId: `stream-${turn}`,
    messages: [{ id, role: 'user', parts: [], createdAt: Date.now() - sentAgo }],
    runtimeState: { schemaVersion: 2, state: 'active', phase, actions: { cancel: true } },
    ...extra,
  } as unknown as Tab
}

const taken: [string, boolean][] = []
let answer = true
let opened = 0

function Composer({ sessionId, canSwitch }: { sessionId: string; canSwitch: boolean }) {
  useOfferStopAndSwitch({
    sessionId,
    canSwitch,
    takeBack: async (id) => {
      taken.push([id, answer])

      return answer
    },
    openModels: () => {
      opened += 1
    },
  })

  return null
}

async function show(shownTab: Tab, composer: boolean | null = true, label = 'Working…') {
  if (!root) {
    const container = dom.document.createElement('div')

    dom.document.body.append(container)
    root = createRoot(container as unknown as HTMLElement)
  }
  await act(async () =>
    root!.render(
      createElement(
        'div',
        null,
        createElement(TaskWaitingNotices, {
          tab: shownTab,
          statusLabel: label,
          sendingFeedback: false,
        }),
        composer === null
          ? null
          : createElement(Composer, { sessionId: `task-${turn}`, canSwitch: composer }),
      ),
    ),
  )
}

async function leave() {
  await act(async () => root?.unmount())
  root = undefined
  dom.document.body.innerHTML = ''
}

beforeEach(() => {
  jest.useFakeTimers()
  turn += 1
  taken.length = 0
  opened = 0
  answer = true
  dom.localStorage.clear()
  setActivityDetailLevel('everything')
})

afterEach(async () => {
  await leave()
  jest.useRealTimers()
})

test('the notice takes the tip’s place after thirty silent seconds, and says it once', async () => {
  const shown = tab()

  await show(shown)
  await wait(SLOW_START_MS - 1)
  assert.equal(notice(), null)
  assert.ok(tip())
  assert.equal(announced(), '')
  await wait(1)
  assert.ok(notice())
  assert.equal(tip(), null)
  assert.equal(announced(), 'The AI is taking a while to start.')
  assert.deepEqual(labels(), ['Stop and switch AI', 'Keep waiting'])
})

test('the count runs from the send, also after leaving the conversation', async () => {
  await show(tab({}, 'working', SLOW_START_MS - 1_000))
  await wait(999)
  assert.equal(notice(), null)
  await wait(1)
  assert.ok(notice())
  const same = tab({}, 'working', SLOW_START_MS)

  await leave()
  await show(same)
  await wait(1)
  assert.ok(notice())
})

test('a sign of life, a question or the end of the turn takes it away', async () => {
  for (const [extra, phase, label] of [
    [{}, 'thinking', 'Thinking…'],
    [{}, 'retrying', 'Retrying the model request…'],
    [{ error: 'boom' }, 'working', 'Working…'],
    [{ runtimeState: { schemaVersion: 2, state: 'idle' } }, 'idle', null],
  ] as const) {
    await show(tab())
    await wait(SLOW_START_MS)
    assert.ok(notice())
    await show(tab(extra, phase), true, label as string)
    assert.equal(notice(), null, phase)
    await leave()
    turn += 1
  }
})

test('keep waiting closes it for this answer only, and the tip stays away', async () => {
  const shown = tab()

  await show(shown)
  await wait(SLOW_START_MS)
  await press('Keep waiting')
  assert.equal(notice(), null)
  assert.equal(tip(), null)
  await leave()
  await show(shown)
  await wait(SLOW_START_MS)
  assert.equal(notice(), null)
  turn += 1
  await show(tab())
  await wait(SLOW_START_MS)
  assert.ok(notice())
})

test('zen mode still offers the way out', async () => {
  setActivityDetailLevel('zen')
  await show(tab())
  await wait(SLOW_START_MS)
  assert.ok(notice())
})

test('without a model to change there is no stop button; a reader gets no button', async () => {
  await show(tab(), false)
  await wait(SLOW_START_MS)
  assert.deepEqual(labels(), ['Keep waiting'])
  await leave()
  turn += 1
  await show(tab({ readOnly: true }), null)
  await wait(SLOW_START_MS)
  assert.ok(notice())
  assert.deepEqual(labels(), [])
})

test('stop and switch takes back this message, then opens the models', async () => {
  await show(tab())
  await wait(SLOW_START_MS)
  await press('Stop and switch AI')
  assert.deepEqual(taken, [[`u${turn}`, true]])
  assert.equal(opened, 1)
})

test('a turn that had already answered does not open the models', async () => {
  answer = false
  await show(tab())
  await wait(SLOW_START_MS)
  await press('Stop and switch AI')
  assert.deepEqual(taken, [[`u${turn}`, false]])
  assert.equal(opened, 0)
})

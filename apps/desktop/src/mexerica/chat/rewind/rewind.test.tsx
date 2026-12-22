import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Tab } from '../../../components/agent/panel/model'
import type { Root } from 'react-dom/client'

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

const calls: unknown[][] = []
const toasts: string[] = []
const reread: string[] = []
let failure: Error | undefined
const answer =
  (name: string) =>
  async (...args: unknown[]) => {
    calls.push([name, ...args])
    if (failure) throw failure
  }

Reflect.set(dom, 'api', {
  mexericaRewind: answer('rewind'),
  mexericaUndoRewind: answer('undo'),
})
mock.module('../../../components/ui/toast', () => ({
  toast: {
    apiError: (
      title: string,
      error: { code?: string },
      { safeDescription }: { safeDescription: (code?: string) => string },
    ) => toasts.push(`${title}: ${safeDescription(error.code)}`),
  },
}))
mock.module('../../../components/agent/panel/timelineEvents', () => ({
  announceTimelineChange: (sessionId: string) => reread.push(sessionId),
}))

const { RewindButton } = await import('./RewindButton')
const { RewindNotice } = await import('./RewindNotice')
const { RewindScope } = await import('./RewindScope')
const { rewindErrorText } = await import('./rewind')

const rewind = { id: 'r1', messageId: 'a1', at: '2026-01-01T00:00:00.000Z', hidden: 4 }
const makeTab = (over: Partial<Tab> = {}): Tab =>
  ({
    sessionId: 's1',
    canRewind: true,
    messages: [
      { id: 'u1', role: 'user', parts: [] },
      { id: 'a1', role: 'assistant', parts: [] },
      { id: 'u2', role: 'user', parts: [] },
      { id: 'a2', role: 'assistant', parts: [] },
    ],
    ...over,
  }) as unknown as Tab

let root: Root | null = null
let host: HTMLDivElement | null = null

async function render(tab: Tab, node: React.ReactElement) {
  host = dom.document.createElement('div') as unknown as HTMLDivElement
  dom.document.body.appendChild(host as unknown as never)
  root = createRoot(host)
  await act(async () =>
    root?.render(
      <RewindScope tab={tab} teamId="t1">
        {node}
      </RewindScope>,
    ),
  )
}

const buttons = () => [...dom.document.querySelectorAll('button')] as unknown as HTMLButtonElement[]
const button = (label: string) =>
  buttons().find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label)
const click = (label: string) =>
  act(async () => {
    const target = button(label)

    assert.ok(target, `no button ${label}`)
    target.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

afterEach(async () => {
  await act(async () => root?.unmount())
  host?.remove()
  root = null
  failure = undefined
  calls.length = 0
  toasts.length = 0
  reread.length = 0
})

test('the action asks first, says files and memories stay, then rewinds and reads again', async () => {
  await render(makeTab(), <RewindButton messageId="a1" />)
  await click('Rewind to here')
  assert.deepEqual(calls, [])
  assert.match(dom.document.body.textContent ?? '', /Files, memories and Tasks stay as they are/)
  await click('Rewind')
  assert.deepEqual(calls, [['rewind', 's1', 'a1', 't1']])
  assert.deepEqual(reread, ['s1'])
  assert.deepEqual(toasts, [])
})

test('an older server, a viewer and the last reply get no action', async () => {
  for (const [tab, id] of [
    [makeTab({ canRewind: undefined }), 'a1'],
    [makeTab({ readOnly: true }), 'a1'],
    [makeTab(), 'a2'],
  ] as const) {
    await render(tab, <RewindButton messageId={id} />)
    assert.equal(button('Rewind to here'), undefined)
    await act(async () => root?.unmount())
    host?.remove()
  }
})

test('a reply in progress disables it', async () => {
  await render(makeTab({ streaming: true }), <RewindButton messageId="a1" />)
  assert.equal(button('Rewind to here')?.disabled, true)
})

test('the mark shows only under its reply, and undoes at once when nothing came after', async () => {
  const messages = makeTab().messages.slice(0, 2)

  await render(
    makeTab({ rewinds: [rewind], messages }),
    <>
      <RewindNotice messageId="u1" />
      <RewindNotice messageId="a1" />
    </>,
  )
  assert.equal(buttons().length, 1)
  assert.match(host?.textContent ?? '', /Messages set aside after this reply: 4/)
  await click('Undo')
  assert.deepEqual(calls, [['undo', 's1', 'r1', 't1']])
})

test('every part set aside under a reply is listed, and each one can return', async () => {
  const rewinds = [
    rewind,
    { ...rewind, id: 'r2', hidden: 2 },
    { ...rewind, id: 'r3', messageId: 'gone', hidden: 9 },
  ]

  await render(
    makeTab({ rewinds, messages: makeTab().messages.slice(0, 2) }),
    <RewindNotice messageId="a1" />,
  )
  assert.equal(buttons().length, 2)
  assert.match(host?.textContent ?? '', /this reply: 4 .*this reply: 2 /)
  await act(async () => {
    buttons()[1]?.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  assert.deepEqual(calls, [['undo', 's1', 'r2', 't1']])
})

test('undoing over newer messages asks first', async () => {
  await render(makeTab({ rewinds: [rewind] }), <RewindNotice messageId="a1" />)
  await click('Undo')
  assert.deepEqual(calls, [])
  assert.match(dom.document.body.textContent ?? '', /set aside in their place/)
})

test('a refusal is explained and the conversation is read again', async () => {
  failure = Object.assign(new Error('busy'), { code: 'decision_pending' })
  await render(makeTab(), <RewindButton messageId="a1" />)
  await click('Rewind to here')
  await click('Rewind')
  assert.deepEqual(toasts, ['Could not rewind the conversation: Answer the open request first.'])
  assert.deepEqual(reread, ['s1'])
  assert.notEqual(rewindErrorText('conversation_busy'), rewindErrorText(undefined))
})

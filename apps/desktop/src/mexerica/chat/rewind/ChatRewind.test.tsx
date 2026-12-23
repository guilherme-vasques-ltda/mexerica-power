import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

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
globalThis.CustomEvent = dom.CustomEvent as never

const calls: unknown[][] = []
const toasts: string[] = []
let failure: Error | undefined
let reads = 0
const answer =
  (name: string) =>
  async (...args: unknown[]) => {
    calls.push([name, ...args])
    if (failure) throw failure
  }

Reflect.set(dom, 'api', { mexericaRewind: answer('rewind'), mexericaUndoRewind: answer('undo') })
mock.module('../../../components/ui/toast', () => ({
  toast: {
    apiError: (
      title: string,
      error: { code?: string },
      { safeDescription }: { safeDescription: (code?: string) => string },
    ) => toasts.push(`${title}: ${safeDescription(error.code)}`),
  },
}))

const { ChatRewindScope } = await import('./ChatRewind')
const { usePostMarks } = await import('./usePostMarks')

const chat = {
  canRewind: true as const,
  messages: ['u1', 'a1', 'u2', 'a2'].map((id) => ({ id })),
}

const post = (id: string, type: string) => ({
  id,
  metadata: {
    version: 1,
    source: type === 'agent' ? 'agent.thread' : 'nuphos',
    sender: { type, id: type, displayName: 'A' },
    sentAt: '2026-01-01T00:00:00.000Z',
  },
})

function Menu({ messageId, ofBot }: { messageId: string; ofBot: boolean }) {
  const { menuItems } = usePostMarks('c1', 'user')

  return menuItems(post(messageId, ofBot ? 'agent' : 'user') as never).map((item) =>
    'onSelect' in item ? (
      <button key={item.key} disabled={item.disabled} onClick={() => item.onSelect?.()}>
        {item.label}
      </button>
    ) : null,
  )
}

const Notice = ({ messageId }: { messageId: string }) =>
  usePostMarks('c1', 'user').notice(messageId)

let root: Root | null = null
let host: HTMLDivElement | null = null

async function render(over: object, node: React.ReactElement, busy = false) {
  await act(async () => root?.unmount())
  host?.remove()
  host = dom.document.createElement('div') as unknown as HTMLDivElement
  dom.document.body.appendChild(host as unknown as never)
  root = createRoot(host)
  await act(async () =>
    root?.render(
      <ChatRewindScope
        teamId="t1"
        channelId="c1"
        chat={{ ...chat, ...over }}
        busy={busy}
        onChanged={() => reads++}
      >
        {node}
      </ChatRewindScope>,
    ),
  )
}

const button = (label: string) =>
  ([...dom.document.querySelectorAll('button')] as unknown as HTMLButtonElement[]).find(
    (b) => b.textContent?.trim() === label,
  )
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
  reads = 0
})

test('the menu item asks first, says groups stay, then rewinds and reads the chat again', async () => {
  await render({}, <Menu messageId="a1" ofBot />)
  await click('Rewind to here')
  assert.deepEqual(calls, [])
  assert.match(dom.document.body.textContent ?? '', /What was said in group chats/)
  await click('Rewind')
  assert.deepEqual(calls, [['rewind', 'c1', 'a1', 't1']])
  assert.equal(reads, 1)
})

test('no item on a person’s post, the last one, a group, an older server or a read-only chat', async () => {
  for (const [over, id, ofBot] of [
    [{}, 'u1', false],
    [{}, 'a2', true],
    [{ canRewind: undefined }, 'a1', true],
    [{ readOnly: true }, 'a1', true],
  ] as const) {
    await render(over, <Menu messageId={id} ofBot={ofBot} />)
    assert.equal(button('Rewind to here'), undefined)
  }
  await render({}, <Menu messageId="a1" ofBot />, true)
  assert.equal(button('Rewind to here')?.disabled, true)
})

test('the mark sits under its message and brings the messages back', async () => {
  const rewinds = [{ id: 'r1', messageId: 'a1', at: '2026-01-01T00:00:00.000Z', hidden: 4 }]

  await render(
    { rewinds, messages: chat.messages.slice(0, 2) },
    <>
      <Notice messageId="u1" />
      <Notice messageId="a1" />
    </>,
  )
  assert.match(host?.textContent ?? '', /Messages set aside after this reply: 4/)
  await click('Undo')
  assert.deepEqual(calls, [['undo', 'c1', 'r1', 't1']])
  assert.equal(reads, 1)
})

test('a refusal says why', async () => {
  for (const [code, why] of [
    ['rewind_mixed', /another chat in the same turn/],
    ['rewind_inside_reply', /last message of that answer/],
  ] as const) {
    failure = Object.assign(new Error(code), { code })
    await render({}, <Menu messageId="a1" ofBot />)
    await click('Rewind to here')
    await click('Rewind')
    assert.match(toasts.at(-1) ?? '', why)
  }
})

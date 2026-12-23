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

const calls: unknown[][] = []
const toasts: string[] = []
let failure: (Error & { code?: string }) | undefined
let version = 0

Reflect.set(dom, 'api', {
  mexericaMarkUnread: async (...args: unknown[]) => {
    calls.push(['unread', ...args])
    if (failure) throw failure
    version += 1

    return {
      activitySeq: 3,
      readSeq: 2,
      unread: true,
      readMarkVersion: version,
      unreadFromMessageId: args[1],
    }
  },
  agentMarkConversationRead: async (id: string, seq: number, _team: string, mark: number) => {
    calls.push(['read', id, seq])

    return { activitySeq: 3, readSeq: 3, unread: false, readMarkVersion: mark }
  },
})
mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (
      title: string,
      error: { code?: string },
      { safeDescription }: { safeDescription: (code?: string) => string },
    ) => void toasts.push(`${title}: ${safeDescription(error.code)}`),
  },
}))

const store = await import('../../lib/agentUnreadSessions')
const { replyMarkItems, rowMarkItems } = await import('./actions')
const { MarkUnreadButton } = await import('./MarkUnreadButton')
const { ReopenTaskAtMark, UnreadFromHere } = await import('./UnreadFromHere')
const { QuoteJumpContext } = await import('../chat-quote/jumpToMessage')

let root: Root | null = null
let host: HTMLDivElement | null = null
const settle = (ms = 0) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))

/** Read to its end on every device, on a server that offers the action unless told otherwise. */
const seed = (sessionId: string, over: object = {}) =>
  store.receiveConversationReadStates([
    { sessionId, teamId: 't1', activitySeq: 3, readSeq: 3, canMarkUnread: true, ...over },
  ])

async function render(node: React.ReactElement) {
  host = dom.document.createElement('div') as unknown as HTMLDivElement
  dom.document.body.appendChild(host as unknown as never)
  root = createRoot(host)
  await act(async () => root?.render(node))
}

const button = () => host?.querySelector('button') ?? undefined
const label = () => button()?.getAttribute('aria-label')
const click = () =>
  act(async () => {
    button()?.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

afterEach(async () => {
  await act(async () => root?.unmount())
  host?.remove()
  root = null
  failure = undefined
  version = 0
  calls.length = 0
  toasts.length = 0
})

const reply = (id: string) => (
  <>
    <UnreadFromHere sessionId={id} messageId="a1" />
    <UnreadFromHere sessionId={id} messageId="a2" />
    <MarkUnreadButton sessionId={id} messageId="a1" />
  </>
)

test('the button marks from its reply, labels it, and then takes the mark back', async () => {
  seed('mark')
  await render(reply('mark'))
  assert.equal(label(), 'Mark as unread from here')
  assert.equal(host?.textContent, '')
  await click()
  assert.deepEqual(calls, [['unread', 'mark', 'a1', 't1']])
  assert.equal(host?.querySelectorAll('[data-unread-from-here]').length, 1)
  assert.equal(host?.textContent, 'Unread')
  assert.equal(label(), 'Mark as read')
  await click()
  assert.deepEqual(calls.at(-1), ['read', 'mark', 3])
  assert.equal(host?.textContent, '')
  assert.deepEqual(toasts, [])
})

test('a failure takes the highlight back and says what to do', async () => {
  seed('fail')
  await render(reply('fail'))
  failure = new Error('raw network text')
  await click()
  assert.equal(host?.textContent, '')
  assert.equal(store.isMarkedUnread('fail'), false)
  failure = Object.assign(new Error('raw'), { code: 'message_not_found' })
  await click()
  assert.deepEqual(toasts, [
    'Could not mark as unread: Check your connection and try again.',
    'Could not mark as unread: The conversation changed. Try again.',
  ])
})

test('where the server does not offer it, no button and no menu item', async () => {
  seed('old', { canMarkUnread: undefined })
  await render(reply('old'))
  assert.equal(button(), undefined)
  assert.deepEqual(replyMarkItems('old', 'a1'), [])
  seed('new')
  assert.equal(replyMarkItems('new', 'a1').length, 1)
  assert.deepEqual(replyMarkItems('new', 'mine', true), [])
  assert.deepEqual(rowMarkItems('old'), [])
})

test('the row marks the whole conversation, then offers to mark it read', async () => {
  const only = () => {
    const [item, ...rest] = rowMarkItems('row')

    assert.ok(item && 'onSelect' in item && rest.length === 0)

    return item
  }

  seed('row')
  assert.equal(only().label, 'Mark as unread')
  void only().onSelect()
  await settle()
  assert.deepEqual(calls, [['unread', 'row', undefined, 't1']])
  assert.equal(only().label, 'Mark as read')
})

/** Opens a Task marked from `a1`, whose drawn messages are `ids`; answers where it went. */
async function reopen(sessionId: string, pages: string[][]) {
  const jumped: string[] = []
  let page = 0
  const draw = () => (
    <QuoteJumpContext.Provider value={(id) => jumped.push(id)}>
      <ReopenTaskAtMark
        sessionId={sessionId}
        messages={pages.slice(0, page + 1).flatMap((ids) => ids.map((id) => ({ id })))}
        loading={false}
        onLoadEarlier={
          page < pages.length - 1
            ? () => {
                page += 1
                queueMicrotask(() => root?.render(draw()))
              }
            : undefined
        }
      />
    </QuoteJumpContext.Provider>
  )

  seed(sessionId, { readSeq: 2, readMarkVersion: 1, unreadFromMessageId: 'a1' })
  const close = store.registerSessionReader(sessionId, () => true)

  await render(draw())
  await settle(300)
  await settle(300)
  close()

  return { jumped, page }
}

test('opening goes once to the marked reply, reading earlier messages to find it', async () => {
  assert.deepEqual(await reopen('near', [['a1', 'a2']]), { jumped: ['a1'], page: 0 })
  await act(async () => root?.unmount())
  assert.deepEqual(await reopen('far', [['a3'], ['a2'], ['a1']]), { jumped: ['a1'], page: 2 })
})

test('a marked reply that is gone leaves the Task at its end', async () => {
  assert.deepEqual(await reopen('gone', [['a3'], ['a2']]), { jumped: [], page: 1 })
})

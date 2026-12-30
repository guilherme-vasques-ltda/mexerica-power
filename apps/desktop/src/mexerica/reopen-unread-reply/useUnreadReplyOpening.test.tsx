import { afterEach, beforeEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useLayoutEffect, useRef } from 'react'

const dom = new Window()
const resizeCallbacks = new Set<() => void>()
const browser = {
  window: dom,
  document: dom.document,
  DOMRect: dom.DOMRect,
  CSS: dom.CSS,
  IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class {
    constructor(private align: () => void) {}
    observe() {
      resizeCallbacks.add(this.align)
    }
    disconnect() {
      resizeCallbacks.delete(this.align)
    }
  },
}

for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { useUnreadReplyOpening } = await import('./useUnreadReplyOpening')

let instance: ReturnType<typeof createRoot>
let host: HTMLElement
const intent = { current: 0 }
let start: ReturnType<typeof useUnreadReplyOpening>['capture']
let pages = 0
let sourceTop: number
const reply = { id: 'reply' }
const lockScrollToHistory = () => {
  intent.current += 1
}
const onLoadEarlier = () => {
  pages += 1
}

function Conversation({ loaded = true }: { loaded?: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const { capture } = useUnreadReplyOpening({
    sessionId: 'work',
    root,
    intent,
    blocked: false,
    messages: loaded ? [reply] : [],
    historyBaseIndex: loaded ? 0 : 40,
    loadingEarlier: false,
    onLoadEarlier,
    lockScrollToHistory,
  })

  useLayoutEffect(() => {
    start = capture
  }, [capture])

  return <div ref={root}>{loaded && <div data-message-id="reply" />}</div>
}

const scroller = () => host.firstElementChild as HTMLElement

function layOut() {
  const node = scroller().firstElementChild!

  node.getBoundingClientRect = () => new DOMRect(0, sourceTop - scroller().scrollTop, 0, 200)
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  instance = createRoot(host)
  intent.current = 0
  pages = 0
  sourceTop = 600
})
afterEach(async () => {
  await act(() => instance.unmount())
  host.remove()
})
const replyPosition = { messageId: 'reply', index: 10 }

test('the first reply stays aligned as earlier content grows until the reader scrolls', async () => {
  await act(() => instance.render(<Conversation />))
  layOut()
  const receive = start()

  await act(() => receive(replyPosition))
  expect(scroller().scrollTop).toBe(584)
  sourceTop += 100
  for (const resize of resizeCallbacks) resize()
  expect(scroller().scrollTop).toBe(684)
  intent.current += 1
  scroller().scrollTop = 720
  sourceTop += 100
  for (const resize of resizeCallbacks) resize()
  expect(scroller().scrollTop).toBe(720)
})

test('an earlier page never moves the viewport after user scroll intent', async () => {
  await act(() => instance.render(<Conversation loaded={false} />))
  const receive = start()

  await act(() => receive(replyPosition))
  expect(pages).toBe(1)
  intent.current += 1
  await act(() => instance.render(<Conversation />))
  expect(scroller().scrollTop).toBe(0)
})

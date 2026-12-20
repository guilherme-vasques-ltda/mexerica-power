import assert from 'node:assert/strict'

import { afterEach, beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useLayoutEffect, useRef } from 'react'

import type { Message } from '../../components/agent/panel/model'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  ResizeObserver: dom.ResizeObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const name of Object.getOwnPropertyNames(dom))
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })

Object.defineProperty(dom, 'matchMedia', {
  configurable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  }),
})

const { ContentMinimap } = await import('./ContentMinimap')
const { CONTENT_MINIMAP_KEY, setContentMinimapEnabled } = await import('./preference')
const { createRoot } = await import('react-dom/client')

const msg = (id: string, role: Message['role'], text: string): Message =>
  ({ id, role, parts: text ? [{ type: 'text', text }] : [] }) as Message

const rect = (top: number, bottom: number) => ({
  top,
  bottom,
  height: bottom - top,
  left: 0,
  right: 400,
  width: 400,
  x: 0,
  y: top,
  toJSON: () => ({}),
})

let root: ReturnType<typeof createRoot> | null = null
let host: HTMLElement | null = null

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setContentMinimapEnabled(true)
})

afterEach(async () => {
  if (root) await act(async () => root?.unmount())
  root = null
  host?.remove()
  host = null
})

function titleOf(item: Element) {
  return item.textContent?.replace(/\s+/g, ' ').trim()
}

function placeMessages(pane: HTMLElement, tops: number[]) {
  const messages = pane.querySelectorAll<HTMLElement>('[data-message-id]')

  messages.forEach((node, index) => {
    const top = tops[index] ?? 0

    node.getBoundingClientRect = () => rect(top, top + 100) as unknown as DOMRect
  })
}

function placeScroll(pane: HTMLElement, height = 400) {
  pane.getBoundingClientRect = () => rect(0, height) as unknown as DOMRect
}

type ConversationOptions = {
  messages: Message[]
  scrollTop?: number
  onBeforeJump?: () => void
}

function ConversationHarness({ messages, scrollTop = 0, onBeforeJump }: ConversationOptions) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const pane = ref.current

    if (!pane) return
    placeScroll(pane)
    placeMessages(pane, [-120, 80, 240, 420, 600])
    pane.scrollTop = scrollTop
    Object.defineProperty(pane, 'scrollTo', {
      configurable: true,
      value: (options: ScrollToOptions | number) => {
        pane.scrollTop = typeof options === 'number' ? options : (options.top ?? pane.scrollTop)
      },
    })
  }, [scrollTop, messages.length])

  return (
    <div style={{ position: 'relative', height: 400 }}>
      <div ref={ref} data-testid="pane" style={{ overflowY: 'auto', height: 400 }}>
        {messages.map((message) => (
          <div key={message.id} data-message-id={message.id}>
            {message.id}
          </div>
        ))}
      </div>
      <ContentMinimap
        mode="conversation"
        messages={messages}
        scrollRef={ref}
        onBeforeJump={onBeforeJump}
      />
    </div>
  )
}

async function mountConversation(options: ConversationOptions) {
  host = dom.document.createElement('div')
  dom.document.body.append(host)
  root = createRoot(host as unknown as HTMLElement)
  await act(async () => root?.render(<ConversationHarness {...options} />))

  return host.querySelector<HTMLElement>('[data-testid="pane"]')!
}

function trigger() {
  return dom.document.querySelector<HTMLElement>('[data-minimap-trigger]')
}

function card() {
  return dom.document.querySelector<HTMLElement>('[data-minimap-card]')
}

function items() {
  return [...dom.document.querySelectorAll<HTMLElement>('[data-minimap-item]')]
}

async function openCard() {
  const button = trigger()

  assert.ok(button, 'Missing minimap trigger')
  await act(async () => button.click())
  await act(async () => {})
}

async function key(keyName: string, target: Element | null = dom.document.activeElement) {
  assert.ok(target, `Missing target for ${keyName}`)
  await act(async () => {
    target.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true }) as never,
    )
  })
}

test('the map stays hidden while there are fewer than three requests', async () => {
  await mountConversation({
    messages: [msg('u1', 'user', 'First'), msg('u2', 'user', 'Second')],
  })

  assert.equal(trigger(), null)
  assert.equal(card(), null)
})

test('the button opens the list with the active request highlighted', async () => {
  await mountConversation({
    messages: [msg('u1', 'user', 'First'), msg('u2', 'user', 'Second'), msg('u3', 'user', 'Third')],
  })

  assert.ok(trigger())
  assert.equal(card(), null)
  await openCard()

  assert.ok(card())
  assert.deepEqual(items().map(titleOf), ['First', 'Second', 'Third'])
  assert.equal(items()[1]?.getAttribute('aria-current'), 'location')
  assert.equal(items()[0]?.getAttribute('aria-current'), null)
})

test('the keyboard moves through the map, Enter jumps and Esc returns focus', async () => {
  const jumped: number[] = []
  const pane = await mountConversation({
    messages: [msg('u1', 'user', 'First'), msg('u2', 'user', 'Second'), msg('u3', 'user', 'Third')],
    onBeforeJump: () => jumped.push(1),
  })
  const scrolls: ScrollToOptions[] = []

  Object.defineProperty(pane, 'scrollTo', {
    configurable: true,
    value: (options: ScrollToOptions) => {
      scrolls.push(options)
    },
  })
  await openCard()
  assert.equal(dom.document.activeElement, items()[1])

  await key('ArrowDown')
  assert.equal(dom.document.activeElement, items()[2])
  await key('ArrowUp')
  assert.equal(dom.document.activeElement, items()[1])
  await key('ArrowUp')
  assert.equal(dom.document.activeElement, items()[0])

  await key('Enter')
  assert.equal(jumped.length, 1)
  assert.equal(scrolls.length, 1)
  assert.equal(scrolls[0]?.behavior, 'smooth')
  assert.equal(trigger()?.getAttribute('aria-expanded'), 'false')
  assert.equal(dom.document.activeElement, trigger())

  await openCard()
  await key('Escape')
  assert.equal(trigger()?.getAttribute('aria-expanded'), 'false')
  assert.equal(dom.document.activeElement, trigger())
})

test('a new message does not pull the transcript or the open map scroll', async () => {
  const first = [
    msg('u1', 'user', 'First'),
    msg('u2', 'user', 'Second'),
    msg('u3', 'user', 'Third'),
  ]
  const pane = await mountConversation({ messages: first, scrollTop: 180 })
  const scrolls: ScrollToOptions[] = []

  Object.defineProperty(pane, 'scrollTo', {
    configurable: true,
    value: (options: ScrollToOptions) => {
      scrolls.push(options)
    },
  })
  await openCard()
  const list = dom.document.querySelector<HTMLElement>('[data-minimap-list]')!

  list.scrollTop = 40
  await act(async () => {
    root?.render(
      <ConversationHarness messages={[...first, msg('u4', 'user', 'Fourth')]} scrollTop={180} />,
    )
  })
  await act(async () => {})

  assert.equal(pane.scrollTop, 180)
  assert.equal(scrolls.length, 0)
  assert.equal(list.scrollTop, 40)
  assert.equal(items().length, 4)
})

test('document mode lists the h1 to h3 headings and jumps to the chosen section', async () => {
  const markdown = '# Um\n\nTexto\n\n## Dois\n\nMais\n\n### Três\n'
  const scrolls: ScrollToOptions[] = []

  function DocumentHarness() {
    const ref = useRef<HTMLDivElement>(null)

    useLayoutEffect(() => {
      const pane = ref.current

      if (!pane) return
      placeScroll(pane)
      Object.defineProperty(pane, 'scrollTo', {
        configurable: true,
        value: (options: ScrollToOptions) => {
          scrolls.push(options)
          pane.scrollTop = options.top ?? pane.scrollTop
        },
      })
      pane
        .querySelectorAll<HTMLElement>('article h1, article h2, article h3')
        .forEach((node, index) => {
          node.getBoundingClientRect = () =>
            rect(120 + index * 180, 260 + index * 180) as unknown as DOMRect
        })
    }, [])

    return (
      <div ref={ref} style={{ overflowY: 'auto', height: 400 }}>
        <ContentMinimap mode="document" content={markdown} />
        <article>
          <h1>Um</h1>
          <p>Texto</p>
          <h2>Dois</h2>
          <h3>Três</h3>
        </article>
      </div>
    )
  }

  host = dom.document.createElement('div')
  dom.document.body.append(host)
  root = createRoot(host as unknown as HTMLElement)
  await act(async () => root?.render(<DocumentHarness />))

  assert.ok(trigger())
  await openCard()
  assert.deepEqual(items().map(titleOf), ['Um', 'Dois', 'Três'])

  await act(async () => items()[2]?.click())
  assert.equal(scrolls.length, 1)
  assert.equal(scrolls[0]?.top, 120 + 2 * 180 - 16)
})

test('the local switch hides the map everywhere', async () => {
  dom.localStorage.setItem(CONTENT_MINIMAP_KEY, 'off')
  setContentMinimapEnabled(false)
  await mountConversation({
    messages: [msg('u1', 'user', 'First'), msg('u2', 'user', 'Second'), msg('u3', 'user', 'Third')],
  })

  assert.equal(trigger(), null)
})

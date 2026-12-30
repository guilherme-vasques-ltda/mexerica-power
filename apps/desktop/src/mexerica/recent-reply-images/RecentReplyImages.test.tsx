import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef } from 'react'

import { registerReplyImage, replyPostIds } from './images'

import type { AgentPersistedMessage } from '../../api/agent-types'

const dom = new Window()
const doc = dom.document
const times = (value: number) => new Date(value).toISOString()
const since = Date.parse('2026-12-28T10:00:00Z')
const post = (id: string, time = since + 1000, agent = 'agent'): AgentPersistedMessage => ({
  id,
  parts: [],
  role: 'assistant',
  metadata: {
    version: 1,
    sender: { type: 'agent', id: agent, displayName: agent },
    source: 'nuphos',
    sentAt: times(time),
  },
})

Object.defineProperty(doc, 'hidden', { value: false })
for (const [key, value] of Object.entries({
  window: dom,
  document: doc,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { RecentReplyImages } = await import('./RecentReplyImages')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 45)))
const box = (top: number, height = 30) => new dom.DOMRect(0, top, 100, height)
const clicked: string[] = []

function picture(
  parent: HTMLElement,
  message: string,
  key: string,
  top: number,
  registered = true,
) {
  const call = doc.createElement('button')
  const article = doc.createElement('article')
  const img = doc.createElement('img')

  call.dataset.replyImageId = key
  call.dataset.replyImageExpires = times(Date.now() + 10_000)
  call.addEventListener('click', () => clicked.push(key))
  if (registered) registerReplyImage(call as unknown as HTMLButtonElement)
  img.src = `https://local.invalid/${key}.png`
  img.alt = key
  let y = top

  Object.defineProperties(img, {
    getBoundingClientRect: { value: () => box(y) },
    complete: { value: true },
    naturalWidth: { value: 80 },
  })
  article.dataset.postId = message
  call.append(img)
  article.append(call)
  parent.append(article)

  return {
    move: (next: number) => {
      y = next
      parent.dispatchEvent(new dom.Event('scroll'))
    },
    expire: () => {
      call.dataset.replyImageExpires = times(Date.now() - 100)
    },
  }
}

test('selects only the current Agent’s posts in the active turn', () => {
  const relayed = post('relay')

  relayed.metadata = { ...relayed.metadata!, botTopicRelay: { kind: 'result' } }
  assert.deepEqual(
    [
      ...replyPostIds(
        [
          post('earlier', since - 1),
          post('other-agent', since + 1000, 'elsewhere'),
          { ...post('stopped'), stoppedByUser: true },
          relayed,
          post('current'),
        ],
        'agent',
        since,
      ),
    ],
    ['current'],
  )
})

test('shows up to three ready images outside view and reuses their original preview', async () => {
  const viewport = doc.createElement('div')
  const container = doc.createElement('div')

  doc.body.append(viewport, container)
  Object.defineProperty(viewport, 'getBoundingClientRect', { value: () => box(0, 100) })
  const scrollRoot = createRef<HTMLElement>()

  scrollRoot.current = viewport as unknown as HTMLElement
  const root = createRoot(container as unknown as HTMLElement)
  const messages = ['first', 'second', 'third', 'fourth', 'duplicate', 'spoof', 'fifth'].map((id) =>
    post(id),
  )

  picture(viewport as unknown as HTMLElement, 'first', 'first', -40)
  picture(viewport as unknown as HTMLElement, 'second', 'second', -40)
  picture(viewport as unknown as HTMLElement, 'third', 'third', -40)
  const fourth = picture(viewport as unknown as HTMLElement, 'fourth', 'fourth', -40)

  picture(viewport as unknown as HTMLElement, 'duplicate', 'fourth', 10)
  picture(viewport as unknown as HTMLElement, 'spoof', 'spoof', -40, false)
  const fifth = picture(viewport as unknown as HTMLElement, 'fifth', 'fifth', 4)
  const shown = () =>
    [...container.querySelectorAll('button[aria-label^="Preview"]')].map((node) =>
      node.getAttribute('aria-label'),
    )
  let dismissals = 0

  try {
    await act(async () =>
      root.render(
        <RecentReplyImages
          scrollRoot={scrollRoot}
          messages={messages}
          agent="agent"
          since={since}
          onDismiss={() => {
            dismissals++
          }}
        />,
      ),
    )
    await settle()
    assert.deepEqual(shown(), ['Preview third', 'Preview second', 'Preview first'])
    await act(async () =>
      container.querySelector<HTMLElement>('button[aria-label="Preview third"]')?.click(),
    )
    assert.deepEqual(clicked, ['third'])

    await act(async () =>
      container.querySelector<HTMLElement>('button[aria-label="Hide recent images"]')?.click(),
    )
    await act(async () => fifth.move(-50))
    await settle()
    assert.deepEqual(shown(), [])
    assert.equal(dismissals, 1)

    const next = picture(viewport as unknown as HTMLElement, 'fifth', 'new', -40)

    await settle()
    assert.deepEqual(shown(), ['Preview new'])
    await act(async () => next.expire())
    await settle()
    assert.deepEqual(shown(), [])
    await act(async () => fourth.move(30))
    await settle()
    assert.deepEqual(shown(), [])
  } finally {
    await act(async () => root.unmount())
    viewport.remove()
    container.remove()
  }
})

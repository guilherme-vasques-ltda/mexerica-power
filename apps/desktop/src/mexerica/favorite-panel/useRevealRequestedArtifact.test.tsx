import assert from 'node:assert/strict'

import { setDefaultTimeout, test } from 'bun:test'
import { createElement, useState } from 'react'

setDefaultTimeout(30_000)

const TEAM = '0123456789abcdef01234567'

async function withDom(run: (container: HTMLElement) => Promise<void>) {
  const { Window } = await import('happy-dom')
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    localStorage: dom.localStorage,
    navigator: dom.navigator,
    CustomEvent: dom.CustomEvent,
    MouseEvent: dom.MouseEvent,
    Node: dom.Node,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  try {
    await run(dom.document.body as unknown as HTMLElement)
  } finally {
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
}

const call = (artifactId: string) => ({
  id: `message-${artifactId}`,
  parts: [
    {
      type: 'tool',
      toolName: 'render_artifact',
      toolCallId: `call-${artifactId}`,
      input: { artifactId, title: 'Panel', kind: 'markdown', content: 'synthetic' },
    },
  ],
})
const filler = (id: number) => ({ id: `m${String(id)}`, parts: [] })

/**
 * A chat view holding only the newest messages, wired as the message list wires
 * its hooks. `pages` are the earlier pages, newest first.
 */
async function chat(
  pages: unknown[][],
  run: (view: {
    opened: string[]
    errors: unknown[]
    loads: () => number
    ask: (artifactId: string) => Promise<void>
    arrive: (artifactId: string) => Promise<void>
    finishReply: () => Promise<void>
  }) => Promise<void>,
  options: { streaming?: boolean } = {},
) {
  await withDom(async (container) => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { requestArtifactOpen } = await import('../../lib/sessionArtifacts')
    const { toast } = await import('../../components/ui/toast')
    const { useOpenRequestedArtifact, usePublishSessionArtifacts } =
      await import('../../components/agent/artifacts/useSessionArtifacts')
    const { useRevealRequestedArtifact } = await import('./useRevealRequestedArtifact')
    const sessionId = crypto.randomUUID()
    const opened: string[] = []
    const errors: unknown[] = []
    const realError = toast.error
    let loads = 0
    let append: (message: unknown) => void = () => {}
    let endReply: () => void = () => {}
    const open = (href: string) => {
      opened.push(href)

      return true
    }

    toast.error = ((title: unknown) => {
      errors.push(title)

      return ''
    }) as typeof toast.error
    const Chat = () => {
      const [messages, setMessages] = useState<unknown[]>([filler(0)])
      const [earlier, setEarlier] = useState(pages)
      const [streaming, setStreaming] = useState(options.streaming === true)

      append = (message) => setMessages((before) => [...before, message])
      endReply = () => setStreaming(false)
      usePublishSessionArtifacts(sessionId, messages as never)
      useOpenRequestedArtifact(sessionId, TEAM, open)
      useRevealRequestedArtifact({
        sessionId,
        messages,
        streaming,
        loadingEarlier: false,
        hasEarlier: earlier.length > 0,
        loadEarlier: () => {
          loads += 1
          setMessages((before) => [...(earlier[0] ?? []), ...before])
          setEarlier((before) => before.slice(1))
        },
      })

      return null
    }
    const root = createRoot(container)

    try {
      await act(() => root.render(createElement(Chat)))
      await run({
        opened,
        errors,
        loads: () => loads,
        ask: (artifactId) => act(() => requestArtifactOpen(sessionId, artifactId)),
        arrive: (artifactId) => act(() => append(call(artifactId))),
        finishReply: () => act(() => endReply()),
      })
    } finally {
      await act(() => root.unmount())
      toast.error = realError
    }
  })
}

const page = `/teams/${TEAM}/artifacts/report`

test('a panel in an earlier page is loaded and opened', async () => {
  await chat([[filler(1)], [call('report')], [filler(2)]], async (view) => {
    await view.ask('report')

    assert.deepEqual(view.opened, [page])
    assert.equal(view.loads(), 2)
    assert.deepEqual(view.errors, [])
  })
})

test('a panel too far up stops after a few pages and says so', async () => {
  const pages = [1, 2, 3, 4, 5, 6, 7].map((id) => [filler(id)])

  await chat([...pages, [call('report')]], async (view) => {
    await view.ask('report')

    assert.equal(view.loads(), 5)
    assert.deepEqual(view.errors, ['Artifact not loaded'])
    assert.deepEqual(view.opened, [])
  })
})

test('a panel the chat no longer has says so, again on each click', async () => {
  await chat([], async (view) => {
    await view.ask('report')
    await view.ask('report')

    assert.deepEqual(view.errors, ['Artifact not loaded', 'Artifact not loaded'])
    // Given up: it must not pop open later on its own.
    await view.arrive('report')
    assert.deepEqual(view.opened, [])
  })
})

test('while a reply runs the request stays, and opens if the reply brings the panel', async () => {
  await chat(
    [],
    async (view) => {
      await view.ask('report')
      await view.arrive('other')

      assert.deepEqual(view.errors, ['Artifact not loaded'])
      await view.arrive('report')
      assert.deepEqual(view.opened, [page])
      await view.finishReply()
      assert.deepEqual(view.errors, ['Artifact not loaded'])
    },
    { streaming: true },
  )
})

test('a panel already loaded opens with no page load and no message', async () => {
  await chat([[filler(1)]], async (view) => {
    await view.arrive('report')
    await view.ask('report')

    assert.deepEqual(view.opened, [page])
    assert.equal(view.loads(), 0)
    assert.deepEqual(view.errors, [])
  })
})

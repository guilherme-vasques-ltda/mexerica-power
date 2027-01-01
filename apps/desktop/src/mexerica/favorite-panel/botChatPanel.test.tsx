// Original code for Mexerica (MEP-1759).
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { setDefaultTimeout, test } from 'bun:test'
import { createElement } from 'react'

setDefaultTimeout(60_000)

const TEAM = 'team'

async function withDom(run: (container: HTMLElement) => Promise<void>) {
  const { Window } = await import('happy-dom')
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    localStorage: dom.localStorage,
    navigator: dom.navigator,
    CustomEvent: dom.CustomEvent,
    Node: dom.Node,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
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

const turns = (...artifactIds: string[]) => ({
  messages: artifactIds.map((artifactId) => ({
    id: `turn-${artifactId}`,
    role: 'assistant',
    createdAt: new Date().toISOString(),
    parts: [
      {
        type: 'tool',
        toolCallId: `call-${artifactId}`,
        toolName: 'render_artifact',
        state: 'output-available',
        input: { artifactId, title: 'Panel', kind: 'markdown', content: 'synthetic' },
        output: 'Shown.',
      },
    ],
  })),
})

type Read = { resolve: (value: unknown) => void; reject: (error: unknown) => void }

/** The Bot's chat reading its cards, with every read of the Bot's turns held by the test. */
async function botChat(
  run: (view: {
    opened: string[]
    errors: unknown[]
    reads: () => number
    ask: (artifactId: string) => Promise<void>
    answer: (...artifactIds: string[]) => Promise<void>
    deliver: (messages: unknown[]) => Promise<void>
    cards: () => string[]
    fail: () => Promise<void>
    allow: (canRead: boolean | undefined) => Promise<void>
  }) => Promise<void>,
  initial: { canRead?: boolean | undefined } = { canRead: true },
) {
  await withDom(async (container) => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { api } = await import('../../api')
    const { toast } = await import('../../components/ui/toast')
    const { requestArtifactOpen } = await import('../../lib/sessionArtifacts')
    const { useBotChatCards } = await import('../../components/channels/useBotChatCards')
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, enabled: false } },
    })
    const channelId = crypto.randomUUID()
    const opened: string[] = []
    const errors: unknown[] = []
    const pending: Read[] = []
    let reads = 0
    let cards: string[] = []
    const real = { read: api.agentGetConversation, error: toast.error }
    const open = (href: string) => {
      opened.push(href)

      return true
    }

    api.agentGetConversation = (() => {
      reads += 1

      return new Promise((resolve, reject) => pending.push({ resolve, reject }))
    }) as never
    toast.error = ((title: unknown) => {
      errors.push(title)

      return ''
    }) as typeof toast.error
    const Chat = ({ canRead }: { canRead: boolean | undefined }) => {
      cards = useBotChatCards(TEAM, channelId, 'bot', canRead, open, false).map((row) => row.key)

      return null
    }
    const root = createRoot(container)
    const render = (canRead: boolean | undefined) =>
      act(() =>
        root.render(
          createElement(QueryClientProvider, { client }, createElement(Chat, { canRead })),
        ),
      )
    const settle = (finish: (read: Read) => void) =>
      act(async () => {
        for (const read of pending.splice(0)) finish(read)
        await new Promise((resolve) => setTimeout(resolve, 0))
      })

    try {
      await render(initial.canRead)
      await run({
        opened,
        errors,
        reads: () => reads,
        ask: (artifactId) => act(() => requestArtifactOpen(channelId, artifactId)),
        answer: (...artifactIds) => settle((read) => read.resolve(turns(...artifactIds))),
        deliver: (messages) => settle((read) => read.resolve({ messages })),
        cards: () => cards,
        fail: () => settle((read) => read.reject(new Error('offline'))),
        allow: render,
      })
    } finally {
      await act(() => root.unmount())
      client.clear()
      api.agentGetConversation = real.read
      toast.error = real.error
    }
  })
}

const page = `/teams/${TEAM}/artifacts/report`

test('a Bot chat opens the panel a link asked for, after reading its cards', async () => {
  await botChat(async (view) => {
    await view.ask('report')

    assert.deepEqual(view.errors, [], 'no warning while the cards are being read')
    await view.answer('report')
    assert.deepEqual(view.opened, [page])
    assert.deepEqual(view.errors, [])
  })
})

test('a Bot chat already showing the panel opens it again on a later click', async () => {
  await botChat(async (view) => {
    await view.answer('report')
    await view.ask('report')

    assert.deepEqual(view.opened, [page])
    assert.deepEqual(view.errors, [])
  })
})

test('a panel the Bot chat does not have says so, only after reading again', async () => {
  await botChat(async (view) => {
    await view.answer()
    await view.ask('report')

    assert.equal(view.reads(), 2)
    assert.deepEqual(view.errors, [])
    await view.answer()
    assert.deepEqual(view.errors, ['Artifact not loaded'])
    assert.deepEqual(view.opened, [])
  })
})

test('a panel made since the last read is found by the click', async () => {
  await botChat(async (view) => {
    await view.answer()
    await view.ask('report')
    await view.answer('report')

    assert.deepEqual(view.opened, [page])
    assert.deepEqual(view.errors, [])
  })
})

test('a failed read says so', async () => {
  await botChat(async (view) => {
    await view.ask('report')
    await view.fail()

    assert.deepEqual(view.errors, ['Artifact not loaded'])
  })
})

test('without permission to read the Bot it says so, once that is known', async () => {
  await botChat(
    async (view) => {
      await view.ask('report')

      assert.deepEqual(view.errors, [], 'no warning while the permission is being checked')
      await view.allow(false)
      assert.deepEqual(view.errors, ['Artifact not loaded'])
      assert.equal(view.reads(), 0)
    },
    { canRead: undefined },
  )
})

const missing = 'research_not_set_up: research_key_missing: No working key.'
const unsearched = (id: string, errorText: string) => ({
  id,
  role: 'assistant',
  createdAt: new Date().toISOString(),
  parts: [
    {
      type: 'tool',
      toolCallId: id,
      toolName: 'mcp__nuphos-tools__research_search',
      state: 'output-error',
      input: { query: 'synthetic' },
      errorText,
    },
  ],
})

test('of the searches a routine could not make, only the newest shows its card in the chat', () =>
  botChat(async ({ deliver, cards }) => {
    await deliver([unsearched('first', missing), unsearched('second', missing)])
    assert.deepEqual(cards(), ['card-second'])
  }))

test('a search refused for its words does not hide that the same run had no key', () =>
  botChat(async ({ deliver, cards }) => {
    const refused = unsearched('refused', 'private_data_refused: Nothing was sent.')
    const run = unsearched('public', missing)

    await deliver([{ ...run, parts: [...run.parts, ...refused.parts] }])
    assert.deepEqual(cards(), ['card-public'])
  }))

test('after a search that had a key, the chat no longer asks for one', () =>
  botChat(async ({ deliver, cards }) => {
    await deliver([
      unsearched('first', missing),
      unsearched('second', 'private_data_refused: Nothing was sent.'),
    ])
    assert.deepEqual(cards(), [])
  }))

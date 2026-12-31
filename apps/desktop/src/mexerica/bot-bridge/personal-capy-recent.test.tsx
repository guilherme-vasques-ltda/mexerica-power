import assert from 'node:assert/strict'

import { afterEach, setSystemTime, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
dom.localStorage.setItem('nuphos.locale', 'en')
const { createRoot } = await import('react-dom/client')
const { focusManager, QueryClientProvider, timeoutManager } = await import('@tanstack/react-query')
const intervals = new Map<ReturnType<typeof setInterval>, number>()

timeoutManager.setTimeoutProvider({
  setTimeout,
  clearTimeout,
  setInterval: (callback, delay) => {
    const timer = setInterval(callback, delay)

    intervals.set(timer, delay ?? 0)

    return timer
  },
  clearInterval: (timer) => {
    intervals.delete(timer)
    clearInterval(timer)
  },
})

const { CapyHistory } = await import('./PersonalCapyDetails')
const { CapyCaptainPage } = await import('./CapyCaptainPage')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const { capyConnectionState } = await import('./personal-capy-session')

const captain = {
  id: 'jam_example',
  projectId: 'orchard',
  name: 'Orchard',
  status: 'idle' as const,
  description: '',
}
const revision = 'a'.repeat(64)
const history = (text: string) => ({
  captain,
  items: [{ id: 'm1', source: 'assistant', text }],
  cursor: null,
  beforeCursor: 'older-cursor-1',
})
const start = new Date('2030-01-01T00:00:00Z').getTime()

afterEach(() => {
  focusManager.setFocused(undefined)
  setSystemTime()
})

// The app's own focus listener sits on whichever window loaded the client first, which in a run
// of several files is not this one.
async function refocus() {
  await act(async () => {
    focusManager.setFocused(false)
    focusManager.setFocused(true)
  })
}

type Answer = (before: string | undefined) => unknown

async function opened(
  teamId: string,
  answer: Answer,
  run: (view: {
    reads: () => number
    text: () => string
    at: (seconds: number) => void
    focus: (times?: number) => Promise<void>
    click: (name: string) => Promise<void>
    refetch: () => Promise<void>
    wait: () => Promise<void>
  }) => Promise<void>,
) {
  let reads = 0

  Object.assign(dom, {
    api: {
      mexericaBotBridge: async (_team: string, op: BridgeOp) => {
        assert.equal(op.kind, 'capy-history')
        reads += 1

        return answer(op.kind === 'capy-history' ? op.before : undefined)
      },
    },
  })
  const scope = {
    teamId,
    userId: 'user',
    epoch: 1,
    connectionVersion: capyConnectionState().version,
  }
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const wait = async () => {
    for (let i = 0; i < 4; i++)
      await act(async () => {
        await Bun.sleep(8)
      })
  }

  setSystemTime(start)
  try {
    await act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(CapyHistory, { scope, captain, revision }),
        ),
      )
    })
    await wait()
    await run({
      reads: () => reads,
      text: () => container.textContent,
      at: (seconds) => setSystemTime(start + seconds * 1000),
      focus: async (times = 1) => {
        for (let i = 0; i < times; i++) {
          await refocus()
          await wait()
        }
      },
      click: async (name) => {
        const button = [...container.querySelectorAll('button')].find(
          (item) => (item.getAttribute('aria-label') ?? item.textContent) === name,
        )

        assert(button, name)
        await act(() => button.click())
        await wait()
      },
      refetch: async () => {
        await act(async () => {
          void queryClient.refetchQueries()
        })
        await wait()
      },
      wait,
    })
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }
}

test('quick focus changes read nothing just after an answer, and once when it is old', async () => {
  await opened(
    'team-focus',
    () => history('All set'),
    async ({ reads, at, focus }) => {
      assert.equal(reads(), 1)
      await focus(10)
      assert.equal(reads(), 1)
      at(6)
      await focus(10)
      assert.equal(reads(), 2)
    },
  )
})

test('Refresh reads even just after an answer', async () => {
  await opened(
    'team-refresh',
    () => history('All set'),
    async ({ reads, click }) => {
      await click('Refresh')
      assert.equal(reads(), 2)
    },
  )
})

for (const [kind, error] of [
  ['temporary', new Error('HTTP 429')],
  ['unexplained', new Error('Something else')],
] as const)
  test(`a read with a ${kind} failure is read again on focus`, async () => {
    let fails = false

    await opened(
      `team-${kind}`,
      () => {
        if (fails) throw error

        return history('All set')
      },
      async ({ reads, click, focus }) => {
        fails = true
        await click('Refresh')
        assert.equal(reads(), 2)
        await focus()
        assert.equal(reads(), 3)
        fails = false
        await focus()
        assert.equal(reads(), 4)
        await focus()
        assert.equal(reads(), 4)
      },
    )
  })

test('a page of older messages polls every 15 s, like the latest one', async () => {
  await opened(
    'team-older',
    (before) => history(before ? 'Older' : 'Latest words'),
    async ({ click }) => {
      assert.deepEqual([...intervals.values()], [15_000])
      await click('Load older messages')
      assert.deepEqual([...intervals.values()], [15_000])
    },
  )
})

test('support withdrawn by the server hides the page on focus, however recent the read', async () => {
  let offered = 3

  Object.assign(dom, {
    api: {
      mexericaSharedTaskEpoch: async () => 1,
      onMexericaSharedTaskScope: () => () => {},
      mexericaBotBridge: async (_team: string, op: BridgeOp) =>
        op.kind === 'capabilities'
          ? { personalCapy: offered }
          : { connected: true, revision, items: [], chosen: [], cursor: null },
    },
  })
  const node = dom.document.createElement('div')

  dom.document.body.append(node)
  const root = createRoot(node as unknown as HTMLElement)
  const wait = async () => {
    for (let i = 0; i < 5; i++)
      await act(async () => {
        await Bun.sleep(8)
      })
  }

  try {
    await act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(
            CurrentUserContext.Provider,
            { value: { id: 'user' } as never },
            createElement(CapyCaptainPage, { teamId: 'team-withdrawn-focus' }),
          ),
        ),
      )
    })
    await wait()
    assert.doesNotMatch(node.textContent, /No access/)
    offered = 2
    await refocus()
    await wait()
    assert.match(node.textContent, /No access/)
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
    node.remove()
  }
})

test('an older answer arriving after a newer one never replaces it', async () => {
  const held: ((value: unknown) => void)[] = []
  let holding = false

  await opened(
    'team-order',
    () => (holding ? new Promise((resolve) => held.push(resolve)) : history('First')),
    async ({ text, at, focus, refetch, wait }) => {
      holding = true
      at(6)
      await focus()
      await refetch()
      assert.equal(held.length, 2)
      await act(async () => held[1]!(history('Newer')))
      await wait()
      await act(async () => held[0]!(history('Stale')))
      await wait()
      assert.match(text(), /Newer/)
      assert.doesNotMatch(text(), /Stale/)
    },
  )
})

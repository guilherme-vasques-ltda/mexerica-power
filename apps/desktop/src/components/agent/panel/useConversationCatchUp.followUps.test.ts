import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test } from 'node:test'

type Change = { teamId: string; sessionId: string | null }
type Message = { id: string; role: 'user' | 'assistant'; parts: unknown[] }
type Effect = { deps: unknown[]; cleanup?: () => void }

const ROUND_TRIP_MS = 80
const prompt: Message = { id: 'prompt', role: 'user', parts: [{ type: 'text', text: 'One' }] }
const answer: Message = { id: 'answer', role: 'assistant', parts: [{ type: 'text', text: 'Two' }] }
const queued: Message = { id: 'queued', role: 'user', parts: [{ type: 'text', text: 'Three' }] }

let clock = 0
let probes: number[] = []
let loads: number[] = []
let joins: number[] = []
let listeners = new Set<(change: Change) => void>()
let server: { messages: Message[]; activeRun?: { streamId: string } }

// The smallest React that keeps refs and re-runs an effect when its dependencies change.
let refs: { current: unknown }[] = []
let effects: Effect[] = []
let refIndex = 0
let effectIndex = 0
const useEffect = (effect: () => (() => void) | undefined, deps: unknown[]) => {
  const index = effectIndex++
  const last = effects[index]

  if (last?.deps.every((dep, at) => Object.is(dep, deps[at]))) return
  last?.cleanup?.()
  effects[index] = { deps, cleanup: effect() }
}

mock.module('react', {
  namedExports: {
    useEffect,
    useLayoutEffect: useEffect,
    useRef: (current: unknown) => {
      const index = refIndex++

      refs[index] ??= { current }

      return refs[index]
    },
    useSyncExternalStore: () => undefined,
    createContext: () => null,
  },
})
mock.module('../../../api.ts', {
  namedExports: {
    api: {
      agentGetConversation: async (_id: string, _team: string, options: { messages?: string }) => {
        ;(options.messages === 'omit' ? probes : loads).push(clock)
        await new Promise((resolve) => setTimeout(resolve, ROUND_TRIP_MS / 2))
        const { messages, activeRun } = server

        await new Promise((resolve) => setTimeout(resolve, ROUND_TRIP_MS / 2))

        return {
          messages,
          messageCount: messages.length,
          transcriptUpdatedAt: `revision-${messages.length}`,
          activeRun,
        }
      },
    },
  },
})
mock.module('../../../lib/analytics.ts', { namedExports: { trackError: () => {} } })
mock.module('../../../hooks/useStableCallback.ts', {
  namedExports: { useStableCallback: (fn: unknown) => fn },
})
mock.module('../../ui/toast.ts', { namedExports: { toast: { error: () => {}, info: () => {} } } })
mock.module('./listedRuntimeState.ts', { namedExports: { listsRuntimeState: () => true } })
mock.module('./taskTranscript.ts', { namedExports: { CONVERSATION_TAIL_LIMIT: 50 } })
mock.module('./persistence.ts', {
  namedExports: {
    fromPersistedMessages: (messages: unknown[]) => messages,
    transcriptSignature: () => '',
  },
})
mock.module('./toUiMessages.ts', { namedExports: { toUiMessages: () => [] } })
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: Object.assign(new EventTarget(), {
    setInterval: (run: () => void, wait: number) => setInterval(run, wait),
    clearInterval: (id: never) => clearInterval(id),
    setTimeout: (run: () => void, wait: number) => setTimeout(run, wait),
    clearTimeout: (id: never) => clearTimeout(id),
    api: {
      onAgentChanges: (listener: (change: Change) => void) => {
        listeners.add(listener)

        return () => listeners.delete(listener)
      },
      agentStart: async (args: { resume?: boolean }) => {
        assert.equal(args.resume, true)
        joins.push(clock)
      },
    },
  }),
})
const { useConversationCatchUp } = await import('./useConversationCatchUp.ts')

const flush = () => new Promise((resolve) => setImmediate(resolve))
const change = (sessionId: string | null = 'chat') => {
  for (const listener of listeners) listener({ teamId: 'team', sessionId })
}

async function advance(ms: number) {
  for (const end = clock + ms; clock < end;) {
    clock += 10
    mock.timers.tick(10)
    await flush()
  }
}

/** Opens the chat and lets its first read pass, so only what the test does next is counted. */
async function openChat(tab: { streaming?: boolean; queued?: { id: string }[] } = {}) {
  const messages = server.messages
  const tabsRef = {
    current: [{ id: 'tab', sessionId: 'chat', stored: true, streaming: false, messages, ...tab }],
  }
  const render = (visible = true) => {
    refIndex = 0
    effectIndex = 0
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Test harness runs the real hook.
    useConversationCatchUp({
      activeTab: tabsRef.current[0],
      currentUser: { id: 'user' },
      kubeContextRef: kept,
      lastSyncedRef: synced,
      setTabs,
      stoppedRunIdsRef: stoppedRuns,
      tabsRef,
      teamId: 'team',
      urlRef: kept,
      visible,
    } as never)
  }
  const kept = { current: undefined }
  const synced = { current: new Map() }
  const stoppedRuns = { current: new Map() }
  const setTabs = (update: (tabs: typeof tabsRef.current) => typeof tabsRef.current) => {
    tabsRef.current = update(tabsRef.current)
    queueMicrotask(render)
  }

  render()
  await advance(1_000)
  probes = []
  loads = []

  return { setTabs, hide: () => render(false) }
}

type Chat = Awaited<ReturnType<typeof openChat>>
const endTurn = ({ setTabs }: Chat) =>
  setTabs((tabs) => tabs.map((tab) => ({ ...tab, streaming: false })))

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
  clock = 0
  probes = []
  loads = []
  joins = []
  refs = []
  effects = []
  listeners = new Set()
  server = { messages: [prompt, answer] }
})
afterEach(async () => {
  for (const effect of effects) effect.cleanup?.()
  // A read left in flight would hold back the next test's.
  await advance(2 * ROUND_TRIP_MS)
  mock.timers.reset()
})

test('a queued message is joined soon after its turn starts, once, and not read again', async () => {
  const chat = await openChat({ streaming: true, queued: [{ id: 'queued' }] })
  const ended = clock

  endTurn(chat)
  await advance(300)
  assert.equal(joins.length, 0)
  server.activeRun = { streamId: 'queued-turn' }
  await advance(700)
  assert.equal(joins.length, 1)
  assert.ok(joins[0]! - ended < 1_000)

  const readsAtJoin = probes.length

  change()
  await advance(2_500)
  assert.equal(probes.length, readsAtJoin)
  assert.equal(joins.length, 1)
})

test('a slow runtime is still joined while the message waits', async () => {
  const chat = await openChat({ streaming: true, queued: [{ id: 'queued' }] })
  const ended = clock

  endTurn(chat)
  await advance(2_500)
  server.activeRun = { streamId: 'queued-turn' }
  await advance(900)
  assert.equal(joins.length, 1)
  assert.ok(joins[0]! - ended < 3_400)
})

test('a change to this chat joins its turn; one to another chat, or to none, reads nothing', async () => {
  await openChat()
  change('another-chat')
  change(null)
  await advance(2_000)
  assert.deepEqual(probes, [])

  server = { messages: [prompt, answer, queued] }
  change()
  await advance(200)
  server.activeRun = { streamId: 'queued-turn' }
  await advance(500)
  assert.equal(joins.length, 1)
})

test('a change with nothing to join is read twice', async () => {
  await openChat()
  change()
  await advance(2_900)
  assert.equal(probes.length, 2)
})

test('a burst during one read leaves a single follow-up', async () => {
  await openChat()
  for (let sent = 0; sent < 10; sent += 1) {
    change()
    await advance(10)
  }
  await advance(2_800)
  assert.equal(probes.length, 2)
})

test('a steady stream of changes neither multiplies the reads nor postpones them forever', async () => {
  await openChat()
  const started = clock

  for (let sent = 0; sent < 18; sent += 1) {
    change()
    await advance(200)
  }
  assert.ok(probes.length <= 6, `${probes.length} reads`)
  assert.ok(probes[1]! - started <= 2_000)
})

test('hiding the chat ends the follow-up reads', async () => {
  const chat = await openChat({ queued: [{ id: 'queued' }] })

  change()
  await advance(500)
  const reads = probes.length

  assert.ok(reads > 0)
  chat.hide()
  assert.equal(listeners.size, 0)
  await advance(5_000)
  assert.equal(probes.length, reads)
})

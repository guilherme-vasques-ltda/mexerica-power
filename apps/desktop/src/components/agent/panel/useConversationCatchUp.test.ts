// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

let cleanup: (() => void) | undefined
let cleanupLayout: (() => void) | undefined
let reads = 0
let settleRead: () => void = () => {}
let listed = false
const asked: unknown[] = []
let readMode: 'stalled' | 'healthy' = 'stalled'
let followCount = 0

type Message = { id: string; role: 'user' | 'assistant'; parts: unknown[] }
const prompt: Message = { id: 'prompt', role: 'user', parts: [{ type: 'text', text: 'Fixture' }] }
const answer: Message = { id: 'answer', role: 'assistant', parts: [{ type: 'text', text: 'Late' }] }
let transcript: Message[] = []
let activeRun: { streamId: string } | undefined
let manualReads = 0
let manualFailure = false
const writes = { credentials: 0, slack: 0, chat: 0 }
const pages: unknown[] = []
const toasts: string[] = []
let delayManualTail: Promise<void> | undefined

const probe = () => ({
  messages: transcript,
  messageCount: transcript.length,
  transcriptUpdatedAt: `revision-${transcript.length}`,
  activeRun,
})

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: Object.assign(new EventTarget(), {
    setInterval: () => 0,
    clearInterval: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    api: {
      onAgentChanges: () => () => {},
      agentGetConversation: async () => {
        writes.credentials++
        writes.slack++

        return probe()
      },
      agentGetConversationMessages: async (
        id: string,
        options: { before: number; limit: number },
        team: string,
      ) => {
        manualReads++
        pages.push({ id, team, ...options })
        if (manualFailure) throw new Error('Fixture read denied')
        await delayManualTail

        return { messages: transcript, firstIndex: 0 }
      },
      agentStart: async (args: { resume?: boolean }) => {
        if (!args.resume) writes.chat++
        assert.equal(args.resume, true)
        followCount++
      },
    },
  }),
})
// Mock React's scheduling and the API only; run the real poll.
mock.module('react', {
  namedExports: {
    useEffect: (effect: () => (() => void) | undefined) => {
      cleanup = effect()
    },
    useRef: <T>(current: T) => ({ current }),
    useLayoutEffect: (effect: () => (() => void) | undefined) => {
      cleanupLayout = effect()
    },
    useSyncExternalStore: () => undefined,
    createContext: () => ({}),
  },
})
mock.module('../../../api.ts', {
  namedExports: {
    api: {
      agentGetConversation: (_id: string, _team: string, options: unknown) => {
        reads += 1
        asked.push(options)
        if (readMode === 'healthy') return Promise.resolve(probe())

        // A stalled connection: the read settles only when the test says so.
        return new Promise((_resolve, reject) => {
          settleRead = () => reject(new Error('stalled'))
        })
      },
    },
  },
})
mock.module('../../../lib/analytics.ts', { namedExports: { trackError: () => {} } })
mock.module('../../../hooks/useStableCallback.ts', {
  namedExports: { useStableCallback: (fn: unknown) => fn },
})
mock.module('../../ui/toast.ts', {
  namedExports: {
    toast: {
      error: (message: string) => toasts.push(message),
      info: (message: string) => toasts.push(message),
    },
  },
})
mock.module('./listedRuntimeState.ts', { namedExports: { listsRuntimeState: () => listed } })
mock.module('./taskTranscript.ts', { namedExports: { CONVERSATION_TAIL_LIMIT: 50 } })
mock.module('./persistence.ts', {
  namedExports: {
    fromPersistedMessages: (messages: unknown[]) => messages,
    transcriptSignature: () => '',
  },
})
mock.module('./toUiMessages.ts', { namedExports: { toUiMessages: () => [] } })
const { useConversationCatchUp } = await import('./useConversationCatchUp.ts')
const { unconfirmedChatNotice } = await import('./conversationCatchUp.ts')

const settle = () => new Promise((resolve) => setImmediate(resolve))

function render(sessionId = 's1') {
  cleanup?.()
  cleanupLayout?.()
  // eslint-disable-next-line react-hooks/rules-of-hooks -- Test harness re-runs the hook's effect.
  useConversationCatchUp({
    activeTab: {
      sessionId,
      claudeCodeRuntimeAttached: true,
      messages: [],
      streaming: false,
    },
    tabsRef: { current: [] },
    teamId: 't1',
    visible: true,
  } as never)
}

function renderConversation(
  userId: string,
  teamId: string,
  sessionId: string,
  error = unconfirmedChatNotice(),
  slackThread?: { channelId: string },
) {
  cleanup?.()
  cleanupLayout?.()
  const tab = { id: 'tab', sessionId, messages: [prompt], streaming: false, error, slackThread }
  const tabsRef = { current: [tab] }
  const setTabs = (update: (tabs: (typeof tab)[]) => (typeof tab)[]) => {
    tabsRef.current = update(tabsRef.current)
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks -- Test harness runs the real hook.
  const refresh = useConversationCatchUp({
    activeTab: tab,
    currentUser: { id: userId },
    kubeContextRef: { current: null },
    lastSyncedRef: { current: new Map() },
    stoppedRunIdsRef: { current: new Map() },
    tabsRef,
    setTabs,
    teamId,
    urlRef: { current: undefined },
    visible: true,
  } as never)

  return { tabsRef, refresh, scope: JSON.stringify([userId, teamId, tab.id, sessionId]) }
}

test('a re-run waits for the catch-up read already in flight', async () => {
  render()
  assert.equal(reads, 1)
  // A new message or a stream ending re-runs the effect while the read hangs.
  render()
  render()
  assert.equal(reads, 1)
  settleRead()
  await settle()
  render()
  assert.equal(reads, 2)
  cleanup?.()
})

test('the probe asks for the runtime state only of a session the list does not publish', async () => {
  for (const isListed of [true, false]) {
    listed = isListed
    asked.length = 0
    // Its own session: the first test leaves a read of s1 in flight.
    render(isListed ? 's2' : 's3')
    settleRead()
    await settle()
    assert.deepEqual(
      asked[0],
      isListed
        ? { tail: 1, messages: 'omit', runtimeState: 'omit' }
        : { tail: 1, messages: 'omit' },
    )
  }
  cleanup?.()
})

test('refresh coalesces clicks, keeps unconfirmed text, and loads the matching late reply', async () => {
  readMode = 'healthy'
  transcript = []
  manualReads = 0
  const { refresh, scope, tabsRef } = renderConversation('user-a', 'team-a', 'late')

  await settle()
  await Promise.all([refresh(scope), refresh(scope), refresh(scope)])
  assert.equal(manualReads, 1)
  assert.deepEqual(toasts.splice(0), ['No reply yet.'])
  assert.deepEqual(tabsRef.current[0]?.messages, [prompt])
  assert.equal(tabsRef.current[0]?.error, unconfirmedChatNotice())

  transcript = [prompt, answer]
  await refresh(scope)
  assert.equal(manualReads, 2)
  assert.deepEqual(tabsRef.current[0]?.messages, [prompt, answer])
  assert.equal(tabsRef.current[0]?.error, null)
  assert.equal(followCount, 0)
})

test('refreshing a Slack-linked conversation uses only the authorized message page', async () => {
  transcript = []
  pages.length = 0
  const { refresh, scope, tabsRef } = renderConversation('user-a', 'team-a', 'linked', undefined, {
    channelId: 'fixture-channel',
  })

  await settle()
  const probesBeforeRefresh = reads

  transcript = [prompt, answer]
  await refresh(scope)
  assert.equal(reads, probesBeforeRefresh)
  assert.deepEqual(pages, [
    { id: 'linked', team: 'team-a', before: Number.MAX_SAFE_INTEGER, limit: 50 },
  ])
  assert.deepEqual(writes, { credentials: 0, slack: 0, chat: 0 })
  assert.equal(followCount, 0)
  assert.deepEqual(tabsRef.current[0]?.messages, [prompt, answer])
})

test('an in-flight refresh from another account or team cannot update the new or old transcript', async () => {
  for (const [nextUser, nextTeam] of [
    ['user-b', 'team-a'],
    ['user-a', 'team-b'],
  ] as const) {
    transcript = []
    const previous = renderConversation('user-a', 'team-a', 'same-session')

    await settle()
    let resume = () => {}

    delayManualTail = new Promise((resolve) => {
      resume = resolve
    })
    const pending = previous.refresh(previous.scope)

    await settle()
    const next = renderConversation(nextUser, nextTeam, 'same-session')

    await settle()
    const countAtSwitch = manualReads

    await next.refresh(previous.scope)
    assert.equal(manualReads, countAtSwitch)
    transcript = [prompt, answer]
    resume()
    await pending
    delayManualTail = undefined
    assert.deepEqual(previous.tabsRef.current[0]?.messages, [prompt])
    assert.deepEqual(next.tabsRef.current[0]?.messages, [prompt])
  }
})

test('a refused read preserves uncertainty, and an active task uses only the existing follow path', async () => {
  transcript = []
  const { refresh, scope, tabsRef } = renderConversation('user-a', 'team-a', 'recover')

  await settle()
  manualFailure = true
  await refresh(scope)
  manualFailure = false
  assert.deepEqual(toasts, ['Could not refresh the conversation.'])
  assert.equal(tabsRef.current[0]?.error, unconfirmedChatNotice())
  assert.equal(followCount, 0)

  activeRun = { streamId: 'existing-task' }
  await refresh(scope)
  assert.equal(followCount, 0)
  renderConversation('user-a', 'team-a', 'active-task')
  await settle()
  assert.equal(followCount, 1)
  activeRun = undefined
  cleanup?.()
  cleanupLayout?.()
})

test('a probe in flight when an approval is answered does not reopen the previous run', async () => {
  const before = followCount

  readMode = 'healthy'
  activeRun = { streamId: 'answered' }
  try {
    const { tabsRef } = renderConversation('user-a', 'team-a', 'approval')
    const continuation = { streaming: true, connected: false, streamId: 'next' }

    tabsRef.current = tabsRef.current.map((tab) => ({ ...tab, ...continuation }))
    await settle()
    assert.equal(followCount, before)
    const current = tabsRef.current[0]

    assert.ok(current && 'streamId' in current)
    assert.equal(current.streamId, 'next')
  } finally {
    activeRun = undefined
    cleanup?.()
    cleanupLayout?.()
  }
})

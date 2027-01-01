import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

import type { Tab } from './model.ts'
import type { OpenConversationCtx } from './openConversation.ts'
import type { AgentConversationDetail } from '../../../api.ts'

// The app's own client and defaults: a copy read under 30 s ago is fresh to a plain query.
const { createQueryClient } = await import('../../../lib/query/client.ts')
const queryClient = createQueryClient()
const reads: string[] = []
let served: AgentConversationDetail
// Each read answers when the test lets it, as one still on the way.
let answered = () => {}
let answer = Promise.resolve()
const identity = <T>(value: T) => value

mock.module('../../../api.ts', {
  namedExports: {
    api: {
      agentGetConversation: async (sessionId: string) => {
        reads.push(sessionId)
        await answer

        return served
      },
    },
  },
})
mock.module('../../../lib/query/client.ts', { namedExports: { queryClient } })
mock.module('../../../i18n/index.ts', { namedExports: { t: identity } })
mock.module('../../../lib/agentRuntimeStates.ts', {
  namedExports: { publishRuntimeStates: () => {} },
})
mock.module('../../../lib/analytics.ts', { namedExports: { trackError: () => {} } })
mock.module('../../../lib/openedConversation.ts', {
  namedExports: { rememberOpenedConversation: () => {} },
})
mock.module('../../ui/toast.ts', { namedExports: { toast: { apiError: () => {} } } })
mock.module('./clientTools.ts', { namedExports: { finalizeIncompleteTools: identity } })
mock.module('./conversationUnavailable.ts', { namedExports: { openingAfterFailure: () => null } })
mock.module('./conversationCredentialAccess.ts', {
  namedExports: { storedConversationCredentialAccess: (stored: unknown) => stored ?? {} },
})
mock.module('./credentialAccess.ts', {
  namedExports: { credentialOptionsLoaded: () => true, credentialSelectionSignature: () => '' },
})
mock.module('./loadedCredentialOptions.ts', {
  namedExports: { loadedCredentialOptions: (_teamId: string, options: unknown) => options },
})
mock.module('./persistence.ts', {
  namedExports: { fromPersistedMessages: identity, transcriptSignature: () => '' },
})
mock.module('./stall.ts', { namedExports: { INTERRUPTED_TOOL_MESSAGE: '', uid: () => 'tab' } })

const { queryKeys } = await import('../../../lib/query/keys.ts')
const { cachedTask, keepTaskSelection, prefetchTask } = await import('./taskTranscript.ts')
const { runOpenConversation } = await import('./openConversation.ts')

const TEAM = 'team'

function detail(text: string, revision: string, extra?: object): AgentConversationDetail {
  return {
    sessionId: 's1',
    title: 'Task',
    messages: [{ role: 'user', content: text }],
    messageCount: 1,
    transcriptUpdatedAt: revision,
    ...extra,
  } as unknown as AgentConversationDetail
}

/** What the sidebar's polled session list says about the Task. */
function listed(revision: string) {
  queryClient.setQueryData(queryKeys.agentSessions(TEAM), [
    { sessionId: 's1', messageCount: 1, transcriptUpdatedAt: revision },
  ])
}

function panel() {
  let tabs: Tab[] = []
  const spinners: unknown[] = []
  const ctx = {
    clearPendingOpen: () => {},
    credentialAccessRef: { current: new Map() },
    credentialOptions: {},
    history: [],
    kubeContextRef: { current: null },
    lastCredentialSyncedRef: { current: new Map() },
    lastSyncedRef: { current: new Map() },
    openGenerationRef: { current: 0 },
    pendingOpenRef: { current: null },
    setActiveId: () => {},
    setOpeningConversation: (value: unknown) => {
      if (value && typeof value !== 'function') spinners.push(value)
    },
    setTabAuditReadOnly: () => {},
    setTabs: (update: Tab[] | ((prev: Tab[]) => Tab[])) => {
      tabs = typeof update === 'function' ? update(tabs) : update
    },
    tabsRef: {
      get current() {
        return tabs
      },
    },
    teamId: TEAM,
    urlRef: { current: '' },
    uploadingTabsRef: { current: new Set() },
  } as unknown as OpenConversationCtx

  return { ctx, spinners, text: () => JSON.stringify(tabs[0]?.messages), tab: () => tabs[0] }
}

beforeEach(() => {
  queryClient.clear()
  reads.length = 0
  answer = Promise.resolve()
})

test('a Task read before, still current in the list, opens from that copy without a read or spinner', async () => {
  queryClient.setQueryData(queryKeys.task(TEAM, 's1'), detail('cached', 'r1'))
  listed('r1')
  const { ctx, spinners, text } = panel()

  await runOpenConversation(ctx, 's1')

  assert.deepEqual(reads, [])
  assert.deepEqual(spinners, [])
  assert.match(text(), /cached/)
})

test('a Task that changed since its copy was read opens from a fresh read, which replaces the copy', async () => {
  queryClient.setQueryData(queryKeys.task(TEAM, 's1'), detail('cached', 'r1'))
  listed('r2')
  served = detail('fresh', 'r2')
  const { ctx, spinners, text } = panel()

  await runOpenConversation(ctx, 's1')

  assert.deepEqual(reads, ['s1'])
  assert.equal(spinners.length, 1)
  assert.match(text(), /fresh/)
  assert.deepEqual(queryClient.getQueryData(queryKeys.task(TEAM, 's1')), served)
})

test('a Task never read opens from a read and keeps it for the next open', async () => {
  listed('r1')
  served = detail('fresh', 'r1')
  const { ctx } = panel()

  await runOpenConversation(ctx, 's1')

  assert.deepEqual(reads, ['s1'])
  assert.equal(cachedTask(queryClient as never, TEAM, 's1'), served)
})

test('a copy with a reply in progress, or one the list does not show, is not used', () => {
  queryClient.setQueryData(
    queryKeys.task(TEAM, 's1'),
    detail('cached', 'r1', { activeRun: { streamId: 'x' } }),
  )
  listed('r1')
  assert.equal(cachedTask(queryClient as never, TEAM, 's1'), undefined)

  queryClient.setQueryData(queryKeys.task(TEAM, 's1'), detail('cached', 'r1'))
  queryClient.setQueryData(queryKeys.agentSessions(TEAM), [])
  assert.equal(cachedTask(queryClient as never, TEAM, 's1'), undefined)
  assert.equal(cachedTask(queryClient as never, undefined, 's1'), undefined)
})

// #4022: read ahead, then "Use in task" in the Inbox; the Task opened from the copy unselected.
test('a Task read before its selection was saved elsewhere opens with that selection', async () => {
  queryClient.setQueryData(queryKeys.task(TEAM, 's1'), detail('cached', 'r1'))
  listed('r1')
  const gmail = { personalCredentialIds: ['gmail'] } as never

  keepTaskSelection(queryClient as never, TEAM, 's1', gmail)
  const { ctx, tab } = panel()

  await runOpenConversation(ctx, 's1')

  assert.deepEqual(reads, [])
  assert.deepEqual(tab()?.credentialAccess, gmail)
})

// #3523: pointing at the row starts the read; the click came before it answered and read again,
// and the second queued behind the first: two round trips before the Task showed.
test('a Task opened while its prefetch is on the way joins that read instead of a second', async () => {
  listed('r1')
  served = detail('fresh', 'r1')
  answer = new Promise<void>((resolve) => {
    answered = resolve
  })
  const { ctx, text } = panel()

  prefetchTask(queryClient as never, TEAM, 's1')
  const opening = runOpenConversation(ctx, 's1')

  answered()
  await opening

  assert.deepEqual(reads, ['s1'])
  assert.match(text(), /fresh/)
})

test("a Bot's topic opens on the Bot's access and mode, with no picker of its own", async () => {
  const { ownsPermissionMode } = await import('./permissionModeMenu.ts')

  listed('r1')
  served = detail('fresh', 'r1', { botTopicOf: 'bot-1' })
  const topic = panel()

  await runOpenConversation(topic.ctx, 's1')
  assert.equal(topic.tab()?.botTopicOf, 'bot-1')
  assert.deepEqual(topic.tab()?.credentialSource, { sessionId: 'bot-1' })
  assert.equal(ownsPermissionMode(topic.tab()!), false)

  queryClient.clear()
  listed('r2')
  served = detail('fresh', 'r2')
  const task = panel()

  await runOpenConversation(task.ctx, 's1')
  assert.equal(task.tab()?.botTopicOf, undefined)
  assert.equal(task.tab()?.credentialSource, undefined)
})

test('with no connection, the messages kept stay on screen while the Task is asked for again', async (t) => {
  const messages = [{ id: 'm', role: 'user', text: 'kept' }]

  t.mock.timers.enable({ apis: ['setTimeout'] })
  Object.assign(globalThis, {
    window: { api: { mexericaKeptChat: async () => messages, mexericaChatOpened: () => {} } },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'window'))
  answer = Promise.reject(new TypeError('fetch failed'))
  const { ctx, spinners } = panel()

  await runOpenConversation(ctx, 's1')
  t.mock.timers.tick(5_000)
  assert.deepEqual(spinners, [
    { sessionId: 's1', title: '' },
    { sessionId: 's1', title: '', kept: messages },
  ])
})

test('messages no longer kept leave the screen without waiting for the server', async (t) => {
  const kept = [[{ id: 'm', role: 'user', text: 'kept' }], null]
  let opening: unknown = null

  t.mock.timers.enable({ apis: ['setTimeout'] })
  Object.assign(globalThis, {
    window: { api: { mexericaKeptChat: async () => kept.shift(), mexericaChatOpened: () => {} } },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'window'))
  answer = Promise.reject(new TypeError('fetch failed'))
  const { ctx } = panel()

  ctx.setOpeningConversation = (value) => {
    opening = typeof value === 'function' ? value(opening as never) : value
  }
  await runOpenConversation(ctx, 's1')
  assert.ok((opening as { kept?: unknown }).kept)
  answer = new Promise(() => {})
  t.mock.timers.tick(5_000)
  for (let i = 0; i < 20; i++) await Promise.resolve()
  assert.deepEqual(opening, { sessionId: 's1', title: '', kept: undefined })
})

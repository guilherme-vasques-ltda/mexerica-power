import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'

import { buildAtlasError } from '../../../../electron/atlas/error'
import { atlasError } from '../../../api/errors'

import type { Tab } from './model'

// The hook runs outside a renderer: `useCallback` is the identity, and the
// server and the toast are replaced so a test sees what a move asked and showed.
const reorders: { sessionId: string; ids: string[] }[] = []
const errors: { title: string; error: unknown; fallback: string }[] = []
const notices: { title: string; description?: string }[] = []
const queueReads: string[] = []
let reorderError: Error | undefined
let readQueue: () => Promise<{ messages: { id: string; mine: boolean; text: string }[] }>
const unqueued: string[] = []
let failWith: unknown

mock.module('react', () => ({
  useCallback: <T,>(fn: T) => fn,
  useRef: <T,>(current: T) => ({ current }),
}))
mock.module('../../../api', () => ({
  api: {
    agentUnqueueMessage: (_session: string, id: string) => {
      unqueued.push(id)

      return failWith ? Promise.reject(failWith) : Promise.resolve()
    },
    agentReorderQueue: (sessionId: string, ids: string[]) => {
      reorders.push({ sessionId, ids })

      return reorderError ? Promise.reject(reorderError) : Promise.resolve({ ok: true })
    },
    agentListQueue: (sessionId: string) => {
      queueReads.push(sessionId)

      return readQueue()
    },
  },
}))
mock.module('../../ui/toast', () => ({
  toast: {
    apiError: (title: string, error: unknown, { fallback }: { fallback: string }) =>
      errors.push({ title, error, fallback }),
    info: (title: string, description?: string) => notices.push({ title, description }),
  },
}))

const { useQueueActions } = await import('./useQueueActions')

function useStrip(ids: string[]) {
  const tabsRef = {
    current: [
      {
        id: 'tab',
        sessionId: 'session-1',
        messages: [],
        queued: ids.map((id) => ({ id, text: id, filePaths: [] })),
      } as unknown as Tab,
    ],
  }
  const setTabs = (update: Tab[] | ((previous: Tab[]) => Tab[])) => {
    tabsRef.current = typeof update === 'function' ? update(tabsRef.current) : update
  }
  const actions = useQueueActions({
    tabsRef,
    setTabs,
    teamId: 'team-1',
    sendSteering: async () => {},
  } as unknown as Parameters<typeof useQueueActions>[0])

  return { actions, order: () => tabsRef.current[0]!.queued!.map((item) => item.id) }
}

beforeEach(() => {
  reorders.length = 0
  errors.length = 0
  notices.length = 0
  queueReads.length = 0
  reorderError = undefined
  readQueue = async () => ({ messages: [] })
  unqueued.length = 0
  failWith = undefined
})

test('moving a message up swaps it with the one ahead, here and on the server', async () => {
  const { actions, order } = useStrip(['first', 'second', 'third'])

  await actions.moveQueuedUp('tab', 'third')

  assert.deepEqual(order(), ['first', 'third', 'second'])
  assert.deepEqual(reorders, [{ sessionId: 'session-1', ids: ['third', 'second'] }])
})

test('the first message has nothing ahead to pass', async () => {
  const { actions, order } = useStrip(['first', 'second'])

  await actions.moveQueuedUp('tab', 'first')

  assert.deepEqual(order(), ['first', 'second'])
  assert.deepEqual(reorders, [])
})

test.each(['first', 'second'])(
  'an already-started turn refreshes before a neutral notice with %s still waiting',
  async (waiting) => {
    const { actions, order } = useStrip(['first', 'second'])
    const read = Promise.withResolvers<Awaited<ReturnType<typeof readQueue>>>()

    const fromMain = buildAtlasError('This message has already started', 'started')

    reorderError = new Error(`Error invoking remote method 'atlas:agent:reorderQueue': ${fromMain}`)
    readQueue = () => read.promise
    const move = actions.moveQueuedUp('tab', 'second')

    await Promise.resolve()
    assert.deepEqual(queueReads, ['session-1'])
    assert.deepEqual(notices, [])
    read.resolve({ messages: [{ id: waiting, mine: true, text: waiting }] })
    await move

    assert.deepEqual(order(), [waiting])
    assert.deepEqual(notices, [
      {
        title: 'The Agent already started on one of the messages',
        description: 'The queue was refreshed.',
      },
    ])
    assert.deepEqual(errors, [])
    assert.deepEqual(reorders, [{ sessionId: 'session-1', ids: ['second', 'first'] }])
    assert.deepEqual(unqueued, [])
  },
)

test('a failed read after a turn started restores the pair and does not report a refresh', async () => {
  const { actions, order } = useStrip(['first', 'second'])

  reorderError = atlasError({ code: 'started', message: 'This message has already started' })
  readQueue = () => Promise.reject(new Error('offline'))
  await actions.moveQueuedUp('tab', 'second')

  assert.deepEqual(order(), ['first', 'second'])
  assert.deepEqual(notices, [
    {
      title: 'The Agent already started on one of the messages',
      description: 'Could not refresh the queue.',
    },
  ])
  assert.deepEqual(errors, [])
  assert.deepEqual(queueReads, ['session-1'])
  assert.equal(reorders.length, 1)
})

test('a failed refresh leaves a newer move between the pair in place', async () => {
  const { actions, order } = useStrip(['first', 'second', 'third'])
  const read = Promise.withResolvers<Awaited<ReturnType<typeof readQueue>>>()

  reorderError = atlasError({ code: 'started', message: 'This message has already started' })
  readQueue = () => read.promise
  const refused = actions.moveQueuedUp('tab', 'second')

  await Promise.resolve()
  reorderError = undefined
  await actions.moveQueuedUp('tab', 'third')
  read.reject(new Error('offline'))
  await refused

  assert.deepEqual(order(), ['second', 'third', 'first'])
})

test('a late refresh from a refused move cannot overwrite a later move', async () => {
  const { actions, order } = useStrip(['first', 'second', 'third'])
  const read = Promise.withResolvers<Awaited<ReturnType<typeof readQueue>>>()

  reorderError = atlasError({ code: 'started', message: 'This message has already started' })
  readQueue = () => read.promise
  const refused = actions.moveQueuedUp('tab', 'second')

  await Promise.resolve()
  assert.deepEqual(queueReads, ['session-1'])
  reorderError = undefined
  await actions.moveQueuedUp('tab', 'third')
  read.resolve({
    messages: ['first', 'second', 'third'].map((id) => ({ id, text: id, mine: true })),
  })
  await refused

  assert.deepEqual(order(), ['second', 'third', 'first'])
  assert.deepEqual(notices, [])
})

test.each([
  ['a transport error', new Error('offline')],
  ['403', atlasError({ code: 'not_sender', message: 'Only the sender can move it' })],
  ['404', atlasError({ code: 'not_found', message: 'This message is no longer waiting' })],
  ['another 409', atlasError({ code: 'computer_wait_not_eligible', message: 'Keeps its place' })],
])('a move refused with %s keeps its error and re-reads the queue', async (_label, error) => {
  const { actions, order } = useStrip(['first', 'second'])

  reorderError = error
  readQueue = async () => ({ messages: [{ id: 'first', mine: true, text: 'first' }] })
  await actions.moveQueuedUp('tab', 'second')

  assert.deepEqual(order(), ['first'])
  assert.deepEqual(errors, [
    {
      title: 'Could not move the message',
      error,
      fallback: 'Check your connection and try again.',
    },
  ])
  assert.deepEqual(notices, [])
  assert.deepEqual(queueReads, ['session-1'])
})

const failedTab = {
  id: 'tab-1',
  sessionId: 'session-1',
  queued: [{ id: 'q1', text: 'Check the deploy', filePaths: [], failed: 'Network error' }],
} as unknown as Tab

function useActions() {
  const state = { tabs: [failedTab] }
  const { removeQueued } = useQueueActions({
    tabsRef: { current: state.tabs },
    setTabs: (next: Tab[] | ((prev: Tab[]) => Tab[])) => {
      state.tabs = typeof next === 'function' ? next(state.tabs) : next
    },
    teamId: 'team-1',
    sendSteering: async () => {},
  } as never)

  return { removeQueued, queued: () => state.tabs[0].queued }
}

// The request behind a failed row may have reached the server (#5951), so Retry
// and take back ask the server to drop it first; a 404 means it never held it.
test('taking back a failed row asks the server to drop it, and a 404 is fine', async () => {
  failWith = new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({ code: 'not_found', message: 'gone' })}`,
  )
  const a = useActions()

  assert.equal(await a.removeQueued('tab-1', 'q1'), true)
  assert.deepEqual(unqueued, ['q1'])
  assert.equal(a.queued()?.length, 0)
})

test('Retry must not send again when the server could not drop the original', async () => {
  failWith = new Error('offline')
  const a = useActions()

  assert.equal(await a.removeQueued('tab-1', 'q1'), false)
  assert.equal(a.queued()?.[0]?.failed, 'Network error')
})

import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ConversationMoveFilesStatusView } from '../../api/agent-types'

const getCalls: [string, string][] = []
const retryCalls: [string, string][] = []
let statuses: ConversationMoveFilesStatusView[] = []
let retryResult: ConversationMoveFilesStatusView = {
  moveId: 'm1',
  count: 2,
  bytes: 3_400_000,
  status: 'importing',
  delivered: 0,
  failed: 0,
}
let retryError: unknown
const toasts: {
  type: 'success' | 'error'
  title: unknown
  description?: unknown
  action?: { label: string; onClick: () => void }
}[] = []

mock.module('../../api', () => ({
  api: {
    agentGetConversationMoveFiles: async (sessionId: string, teamId: string) => {
      getCalls.push([sessionId, teamId])

      return statuses.shift() ?? statuses.at(-1) ?? retryResult
    },
    agentRetryConversationMoveFiles: async (sessionId: string, teamId: string) => {
      retryCalls.push([sessionId, teamId])
      if (retryError) throw retryError

      return retryResult
    },
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    success: (title: unknown) => toasts.push({ type: 'success', title }),
    error: (
      title: unknown,
      description: unknown,
      opts?: { action?: { label: string; onClick: () => void } },
    ) =>
      toasts.push({
        type: 'error',
        title,
        description,
        ...(opts?.action ? { action: opts.action } : {}),
      }),
    info: () => {},
    apiError: () => {},
  },
}))
mock.module('../../i18n/index.ts', () => ({
  locale: 'en',
  t: (text: string, vars?: Record<string, string | number>) =>
    vars ? text.replace(/\{(\w+)\}/g, (match, key: string) => String(vars[key] ?? match)) : text,
}))

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { useCarriedFilesStatus } = await import('./useCarriedFilesStatus')

let control: ReturnType<typeof useCarriedFilesStatus> | undefined

function Harness({ intervalMs = 5 }: { intervalMs?: number }) {
  // eslint-disable-next-line react-hooks/globals -- test harness exposes the hook control to the test.
  control = useCarriedFilesStatus({ intervalMs, maxMs: 2_000 })

  return null
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const wait = (ms: number) => act(async () => sleep(ms))
const watch = {
  sessionId: 's1',
  teamId: 't1',
  targetName: 'Mac Studio do escritório',
  move: {
    moveId: 'm1',
    count: 2,
    bytes: 3_400_000,
    status: 'importing' as const,
  },
}

async function mount(intervalMs = 5) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(Harness, { intervalMs })))

  return {
    unmount: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

const view = (
  overrides: Partial<ConversationMoveFilesStatusView>,
): ConversationMoveFilesStatusView => ({
  moveId: 'm1',
  count: 2,
  bytes: 3_400_000,
  status: 'importing',
  delivered: 0,
  failed: 0,
  ...overrides,
})

beforeEach(() => {
  getCalls.length = 0
  retryCalls.length = 0
  toasts.length = 0
  control = undefined
  statuses = []
  retryResult = view({})
  retryError = undefined
})

test('polls until done and shows one success toast', async () => {
  statuses = [view({ status: 'importing' }), view({ status: 'done', delivered: 2 })]
  const mounted = await mount(5)

  await act(() => control!.start(watch))
  await wait(40)
  assert.ok(getCalls.length >= 2)
  assert.equal(toasts.length, 1)
  assert.deepEqual(toasts[0], {
    type: 'success',
    title: '2 files reached Mac Studio do escritório',
  })
  await mounted.unmount()
})

test('partial and failed end the poll and offer Try again, which calls retry and polls again', async () => {
  statuses = [view({ status: 'partial', delivered: 1, failed: 1, count: 2 })]
  retryResult = view({ status: 'importing' })
  const mounted = await mount(5)

  await act(() => control!.start(watch))
  await wait(25)
  assert.equal(toasts.length, 1)
  assert.equal(toasts[0]?.title, 'Only 1 of 2 files reached Mac Studio do escritório')
  assert.equal(
    toasts[0]?.description,
    'Try again. If it keeps failing, move the conversation again.',
  )
  assert.equal(toasts[0]?.action?.label, 'Try again')

  const retryToast = toasts[0]

  toasts.length = 0
  statuses = [view({ status: 'done', delivered: 2 })]
  await act(async () => {
    retryToast?.action?.onClick()
    await Promise.resolve()
  })
  await wait(30)
  assert.deepEqual(retryCalls, [['s1', 't1']])
  assert.equal(toasts.length, 1)
  assert.equal(toasts[0]?.type, 'success')
  await mounted.unmount()
})

test('failed offers Try again and expired offers none', async () => {
  statuses = [view({ status: 'failed', failed: 2 })]
  const failed = await mount(5)

  await act(() => control!.start(watch))
  await wait(25)
  assert.equal(toasts[0]?.type, 'error')
  assert.equal(toasts[0]?.title, 'The files did not reach Mac Studio do escritório')
  assert.equal(toasts[0]?.description, 'The conversation already moved. Try again.')
  assert.equal(toasts[0]?.action?.label, 'Try again')
  await failed.unmount()

  toasts.length = 0
  statuses = [view({ status: 'expired' })]
  const expired = await mount(5)

  await act(() => control!.start(watch))
  await wait(25)
  assert.equal(toasts[0]?.type, 'error')
  assert.equal(toasts[0]?.title, 'The files did not reach Mac Studio do escritório')
  assert.equal(
    toasts[0]?.description,
    'The conversation already moved, but its files did not go along.',
  )
  assert.equal(toasts[0]?.action, undefined)
  await expired.unmount()
})

test('a failed Try again explains the conversation already moved without its files', async () => {
  statuses = [view({ status: 'failed', failed: 2 })]
  retryError = new Error('offline')
  const mounted = await mount(5)

  await act(() => control!.start(watch))
  await wait(25)
  const failedToast = toasts[0]

  toasts.length = 0
  await act(async () => {
    failedToast?.action?.onClick()
    await Promise.resolve()
  })
  await wait(20)
  assert.deepEqual(retryCalls, [['s1', 't1']])
  assert.equal(toasts.length, 1)
  assert.equal(toasts[0]?.type, 'error')
  assert.equal(toasts[0]?.title, 'The files did not reach Mac Studio do escritório')
  assert.equal(
    toasts[0]?.description,
    'The conversation already moved, but its files did not go along.',
  )
  assert.equal(toasts[0]?.action, undefined)
  await mounted.unmount()
})

test('unmount stops the poll and shows nothing', async () => {
  statuses = [view({ status: 'importing' })]
  const mounted = await mount(50)

  await act(() => control!.start(watch))
  await wait(5)
  const callsBeforeUnmount = getCalls.length

  await mounted.unmount()
  await wait(80)
  assert.equal(getCalls.length, callsBeforeUnmount)
  assert.equal(toasts.length, 0)
})

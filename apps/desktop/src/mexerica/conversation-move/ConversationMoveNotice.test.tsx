import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { atlasError } from '../../api/errors'

import type { MoveRequest } from './moveStore'

let checkError: Error | undefined
let checks: Record<string, unknown> = {}
let failures: unknown[] = []
const sent: unknown[][] = []

mock.module('../../api', () => ({
  api: {
    agentCheckConversationMove: async () => {
      if (checkError) throw checkError

      return checks
    },
    agentMoveConversationRuntime: async (...args: unknown[]) => {
      sent.push(args)
      const failure = failures.shift()

      if (failure) throw failure

      return { runtimeId: args[2], runtimeLabel: 'x', agentRuntime: 'claude-code' }
    },
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: { error: () => {}, apiError: () => {} },
}))

const dom = new Window()
const globals: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis) && !(key in globals)) globals[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { ConversationMoveNotice } = await import('./ConversationMoveNotice')
const { retryWaiting, stopAndMove, moveNoticeSeen, startMove, confirmMove, selectProjectChange } =
  await import('./moveFlow')
const { forgetMoves, moveKey } = await import('./moveStore')

const apiError = (code: string, message = 'raw server text') =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message })}`)
const current = { computer: null, losing: [], canGrant: false, waitsForTurn: true }
const body = dom.document.body
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

function request(sessionId = 'one', extra: Partial<MoveRequest> = {}): MoveRequest {
  return {
    teamId: 'team',
    sessionId,
    surface: 'composer',
    bot: false,
    from: { runtimeId: 'old', name: 'Laptop' },
    to: { runtimeId: 'new', name: 'Studio' },
    target: { instance: { id: 'new', kind: 'development' } as never },
    busy: false,
    setMoving: () => {},
    moved: async () => {},
    ...extra,
  }
}

async function show(sessionId = 'one') {
  const container = dom.document.createElement('div')
  let cancelled = 0

  body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = (responding: boolean) =>
    act(() =>
      root.render(
        createElement(ConversationMoveNotice, {
          moveId: moveKey('team', sessionId),
          responding,
          onCancelled: () => cancelled++,
        }),
      ),
    )

  await render(false)

  return {
    render,
    text: () => container.textContent,
    cancelled: () => cancelled,
    has: (selector: string) => Boolean(container.querySelector(selector)),
    press: async (label: string) => {
      const button = [...container.querySelectorAll('button')].find(
        (item) => item.textContent === label || item.getAttribute('aria-label') === label,
      )

      assert.ok(button, `button ${label}`)
      await act(() => (button as unknown as HTMLButtonElement).click())
      await settle()
    },
    start: async (next: MoveRequest) => {
      await act(() => startMove(next))
    },
  }
}

beforeEach(() => {
  forgetMoves()
  body.replaceChildren()
  checks = current
  checkError = undefined
  failures = []
  sent.length = 0
})

test('files that go along move without a question, and the move can be undone', async () => {
  checks = { ...current, files: { count: 2, bytes: 10 }, filesDestination: 'ok' }
  const view = await show()

  await view.start(request())
  assert.match(view.text(), /The conversation now runs on Studio/u)
  assert.ok(view.has('[role=status]'))
  assert.deepEqual(sent[0]?.slice(2), ['new', undefined, true, undefined, { whenIdle: true }])
  await view.press('Undo')
  assert.deepEqual(sent[1]?.slice(2), [
    'old',
    undefined,
    undefined,
    undefined,
    { whenIdle: true, undo: true },
  ])
  assert.match(view.text(), /now runs on Laptop/u)
  assert.doesNotMatch(view.text(), /Undo/u)
  await act(() => moveNoticeSeen(moveKey('team', 'one')))
  assert.equal(view.text(), '')
})

test('what stays behind is asked about, and cancelling gives the focus back', async () => {
  checks = { ...current, unsent: { state: 'changed', files: 3, commits: 1, noRemote: false } }
  const view = await show()

  await view.start(request())
  assert.match(view.text(), /conversation history moves to Studio/u)
  assert.match(view.text(), /stay on Laptop: 3 files and 1 unsent commit\./u)
  assert.ok(document.activeElement?.textContent?.includes('Move anyway'))
  await view.press('Cancel')
  assert.equal(view.text(), '')
  assert.equal(view.cancelled(), 1)
  assert.equal(sent.length, 0)
  await view.start(request())
  await view.press('Move anyway')
  assert.equal(sent.length, 1)
})

test('confirmation refreshes changed file details before moving', async () => {
  checks = {
    ...current,
    files: { count: 2, bytes: 10 },
    filesDestination: 'ok',
    unsent: { state: 'changed', files: 1, commits: 0, noRemote: false },
  }
  const view = await show()

  await view.start(request())
  assert.match(view.text(), /2 files/u)
  checks = {
    ...checks,
    files: { count: 600, bytes: 10, overLimit: 'files' },
  }
  await act(() => confirmMove(moveKey('team', 'one')))
  assert.equal(sent.length, 0)
  assert.match(view.text(), /over the limit of 500 files or 200 MB/u)
  assert.match(view.text(), /Move anyway/u)
})

test('confirmation refreshes computer access before granting it', async () => {
  checks = { ...current, unsent: { state: 'changed', files: 1, commits: 0, noRemote: false } }
  const view = await show()

  await view.start(request())
  checks = {
    ...checks,
    canGrant: true,
    computer: { deviceId: 'device', label: 'Studio computer' },
    losing: [{ id: 'person', name: 'Teammate' }],
  }
  await act(() => confirmMove(moveKey('team', 'one')))
  assert.equal(sent.length, 0)
  await view.press('Move anyway')
  assert.equal(sent[0]?.[3], true)
})

test('selected project changes travel only after the explicit preview confirmation', async () => {
  const file = { path: 'src/new.ts', status: 'added', size: 12, sha256: 'a'.repeat(64) }

  checks = { ...current, projectChanges: { files: [file], bytes: 12, skipped: 0 } }
  const view = await show()

  await view.start(request())
  assert.equal(sent.length, 0)
  await act(() => selectProjectChange(moveKey('team', 'one'), file as never, true))
  await view.press('Move anyway')
  assert.deepEqual(sent[0]?.[5], [file])
})

test('a move waits for the response, then goes when it ends', async () => {
  failures = [apiError('conversation_busy')]
  const view = await show()

  await view.render(true)
  await view.start(request('one', { busy: true }))
  assert.match(view.text(), /Moves to Studio when the Agent finishes/u)
  await view.render(false)
  await settle()
  assert.deepEqual(sent[1]?.[6], { whenIdle: true })
  assert.match(view.text(), /now runs on Studio/u)
})

test('a waiting move can stop the response, or be cancelled', async () => {
  failures = [apiError('conversation_busy'), undefined, apiError('conversation_busy')]
  const view = await show()

  await view.start(request())
  await view.press('Stop and move now')
  assert.deepEqual(sent[1]?.[6], {})
  assert.match(view.text(), /now runs on Studio/u)
  await view.start(request())
  await view.press('Cancel')
  assert.equal(view.text(), '')
  assert.equal(sent.length, 3)
})

test('stopping while a retry is on its way still stops the response', async () => {
  failures = [apiError('conversation_busy'), apiError('conversation_busy')]
  const view = await show()

  await view.start(request())
  await act(async () => {
    retryWaiting(moveKey('team', 'one'))
    stopAndMove(moveKey('team', 'one'))
  })
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  assert.deepEqual(sent[2]?.[6], {})
  assert.match(view.text(), /now runs on Studio/u)
})

test('an older server asks before stopping a response and gets no new fields', async () => {
  checks = { computer: null, losing: [], canGrant: false }
  const view = await show()

  await view.start(request('one', { busy: true }))
  assert.match(view.text(), /response in progress will be stopped/u)
  await view.press('Move anyway')
  assert.equal(sent[0]?.length, 6)
  assert.doesNotMatch(view.text(), /Undo/u)
})

test('a failure says why in the app’s words, where the conversation stayed, and retries', async () => {
  failures = [new Error('socket hang up')]
  const view = await show()

  await view.start(request())
  assert.ok(view.has('[role=alert]'))
  assert.match(view.text(), /The conversation is still on Laptop/u)
  assert.match(view.text(), /did not accept the move/u)
  assert.doesNotMatch(view.text(), /socket/u)
  await view.press('Try again')
  assert.match(view.text(), /now runs on Studio/u)
})

test('a destination that is off is named in the reason', async () => {
  failures = [apiError('runtime_offline')]
  const view = await show('one')

  await view.start(request('one'))
  assert.match(view.text(), /The conversation is still on Laptop/u)
  assert.match(view.text(), /Studio is not connected/u)
})

test('two conversations move on their own', async () => {
  failures = [apiError('conversation_busy')]
  const first = await show('one')
  const second = await show('two')

  await first.start(request('one'))
  await second.start(request('two', { to: { runtimeId: 'third', name: 'Cloud' } }))
  assert.match(first.text(), /Moves to Studio when the Agent finishes/u)
  assert.match(second.text(), /now runs on Cloud/u)
})

test('a refreshed preview forgets a service list the destination no longer provides', async () => {
  const unsent = { state: 'changed', files: 1, commits: 0, noRemote: false }

  checks = { ...current, unsent, services: { revision: 'one', items: [] } }
  const view = await show()

  await view.start(request())
  checks = { ...current, unsent }
  await act(() => confirmMove(moveKey('team', 'one')))
  assert.equal(sent.length, 0)
  await view.press('Move anyway')
  assert.equal(sent.length, 1)
})

test('a failed destination check never silently moves a task', async () => {
  const view = await show()

  checkError = new Error('offline')
  await view.start(request())
  assert.equal(sent.length, 0)
  assert.match(view.text(), /Check your connection/)
})

test('a legacy route absence still allows explicit confirmation', async () => {
  const view = await show()

  checkError = atlasError({ code: 'route_not_found', message: 'Route not found' })
  await view.start(request('one', { busy: true }))
  await view.press('Move anyway')
  assert.equal(sent.length, 1)
})

test('a different recipient with the same name needs a new confirmation', async () => {
  const view = await show()

  checks = {
    ...current,
    canGrant: true,
    computer: { deviceId: 'one', label: 'Studio' },
    losing: [{ id: 'first', name: 'Alex' }],
  }
  await view.start(request())
  checks = { ...checks, losing: [{ id: 'second', name: 'Alex' }] }
  await act(() => confirmMove(moveKey('team', 'one')))
  assert.equal(sent.length, 0)
  await view.press('Move anyway')
  assert.equal(sent.length, 1)
})

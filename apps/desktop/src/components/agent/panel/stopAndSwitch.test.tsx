// The slow-start button's way through the panel's retract and the composer (MEP-1796).
import assert from 'node:assert/strict'

import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, createRef } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const name of Object.getOwnPropertyNames(dom))
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })

const calls: string[] = []
const toasts: string[] = []
let retract: () => Promise<unknown> = () => Promise.resolve({})

mock.module('../../ui/toast', () => ({
  toast: {
    info: (title: string) => toasts.push(title),
    apiError: (title: string) => toasts.push(title),
  },
}))

const { api } = await import('../../../api')

Object.assign(api, {
  agentRetractMessage: (_session: string, id: string) => {
    calls.push(`retract ${id}`)

    return retract()
  },
  agentCancelRuntime: () => {
    calls.push('cancel')

    return Promise.resolve({ status: 'cancelled' })
  },
  agentUnqueueMessage: () => {
    calls.push('unqueue')

    return Promise.resolve({ text: 'queued' })
  },
})

const { usePanelQueueWatchdogs } = await import('./usePanelQueueWatchdogs')
const { useComposerRecall } = await import('./useComposerRecall')
const { rememberDispatchedDraft } = await import('./queuedAutoSend')
const { createRoot } = await import('react-dom/client')

type Panel = ReturnType<typeof usePanelQueueWatchdogs>
type Recall = ReturnType<typeof useComposerRecall>
type State = Parameters<typeof useComposerRecall>[0]
type Tab = Parameters<typeof usePanelQueueWatchdogs>[0]['activeTab']

let panel: Panel
let composer: Recall
let tabs: NonNullable<Tab>[] = []
let files: string[] = []
let editor: HTMLDivElement
let root: ReturnType<typeof createRoot>

const state = () =>
  ({
    ref: { current: editor },
    composingRef: { current: false },
    isEmpty: !editor.textContent,
    filePaths: files,
    setFilePaths: (next: string[] | ((prev: string[]) => string[])) => {
      files = typeof next === 'function' ? next(files) : next
    },
    syncEmpty: () => {},
    readText: () =>
      [...editor.childNodes].map((n) => (n.nodeName === 'BR' ? '\n' : n.textContent)).join(''),
  }) as unknown as State

const setTabs = (next: typeof tabs | ((prev: typeof tabs) => typeof tabs)) => {
  tabs = typeof next === 'function' ? next(tabs) : next
}

function Harness({ expose }: { expose: (p: Panel, c: Recall) => void }) {
  const panel = usePanelQueueWatchdogs({
    activeId: 'tab',
    activeTab: tabs[0],
    panelRootRef: createRef(),
    setTabs: setTabs as never,
    tabsRef: {
      get current() {
        return tabs
      },
    },
    teamIdRef: { current: 'team' },
  })
  const composer = useComposerRecall(
    state(),
    false,
    { retract: panel.retractLatest, history: [] },
    () => false,
  )

  expose(panel, composer)

  return null
}

beforeEach(async () => {
  calls.length = 0
  toasts.length = 0
  files = []
  retract = () => Promise.resolve({})
  rememberDispatchedDraft('stream', { id: 'u1', text: 'first ask', filePaths: ['/Users/me/a.png'] })
  tabs = [
    {
      id: 'tab',
      sessionId: 'task',
      streaming: true,
      streamId: 'stream',
      messages: [{ id: 'u1', role: 'user', parts: [] }],
      runtimeState: { schemaVersion: 2, state: 'active', actions: { cancel: true } },
    } as unknown as NonNullable<Tab>,
  ]
  editor = dom.document.createElement('div') as unknown as HTMLDivElement
  dom.document.body.append(editor as never)
  root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const expose = (p: Panel, c: Recall) => {
    panel = p
    composer = c
  }

  await act(async () => root.render(createElement(Harness, { expose })))
})

afterEach(async () => {
  await act(async () => root.unmount())
  dom.document.body.innerHTML = ''
})

const answered = () =>
  Promise.reject(
    new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code: 'message_answered', message: 'x' })}`),
  )

test('the message comes back once, nothing is sent again, and the turn is gone', async () => {
  assert.equal(await composer.takeBack('u1'), true)
  assert.equal(editor.textContent, 'first ask')
  assert.deepEqual(files, ['/Users/me/a.png'])
  assert.deepEqual(tabs[0]!.messages, [])
  assert.deepEqual(calls, ['retract u1'])
})

test('what is being written stays, below the message that came back', async () => {
  editor.textContent = 'still writing'
  files = ['/Users/me/b.txt']
  await composer.takeBack('u1')
  assert.equal(state().readText(), 'first ask\n\nstill writing')
  assert.deepEqual(files, ['/Users/me/b.txt', '/Users/me/a.png'])
})

test('an answer that arrived first keeps running, and the copy leaves the field', async () => {
  editor.textContent = 'still writing'
  retract = answered
  assert.equal(await composer.takeBack('u1'), false)
  assert.equal(editor.textContent, 'still writing')
  assert.deepEqual(files, [])
  assert.equal(tabs[0]!.messages.length, 1)
  assert.equal(tabs[0]!.phase, null)
  // Esc stops such a turn; the button must not.
  assert.deepEqual(calls, ['retract u1'])
  assert.deepEqual(toasts, ['The AI had already started answering, so it keeps going.'])
})

test('Esc still stops a turn that answered first', async () => {
  retract = answered
  const draft = await panel.retractLatest()

  assert.equal(await draft!.undone, true)
  assert.deepEqual(calls, ['retract u1', 'cancel'])
})

test('a second click, another turn or a message queued meanwhile do nothing', async () => {
  assert.equal(panel.retractLatest({ turn: 'other' }), null)
  const first = composer.takeBack('u1')

  assert.equal(await composer.takeBack('u1'), false)
  await first
  assert.deepEqual(calls, ['retract u1'])
  tabs = [{ ...tabs[0]!, queued: [{ id: 'q1', text: 'next', filePaths: [] }] as never }]
  assert.equal(panel.retractLatest({ turn: 'u1' }), null)
  assert.deepEqual(calls, ['retract u1'])
})

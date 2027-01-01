import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DropPreview, PaneRect } from '../../app/workspace/splitLayout'
import type { WorkspaceStore } from '../../app/workspace/store/workspaceStore'
import type { Root } from 'react-dom/client'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

Object.defineProperty(window, 'api', {
  configurable: true,
  value: new Proxy(
    { apiUrlSync: () => 'https://api.example.com' },
    { get: (own, name) => Reflect.get(own, name) ?? (() => Promise.resolve(null)) },
  ),
})

const { createRoot } = await import('react-dom/client')
const { SplitDropOverlay } = await import('../../app/workspace/SplitDropOverlay')
const { PANE_DRAG_TYPE, SESSION_DRAG_TYPE } = await import('../../app/workspace/splitLayout')
const { createWorkspaceState, teamScopeOf } =
  await import('../../app/workspace/store/workspaceState')
const { createWorkspaceStore } = await import('../../app/workspace/store/workspaceStore')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { setBroadcastMode } = await import('../broadcast-mode/broadcastStore')

const rects: PaneRect[] = [
  { id: 'a', left: 0, top: 0, width: 50, height: 100 },
  { id: 'b', left: 50, top: 0, width: 50, height: 100 },
]
const long = 'Quarterly planning for the northern orchard and every cooperative nearby'

queryClient.setQueryData(queryKeys.agentSessions('team-1'), [
  { sessionId: 'proposal', title: 'Proposal' },
  { sessionId: 'costs', title: 'Costs' },
  { sessionId: 'long', title: long },
])

let root: Root | null = null
let host: HTMLElement

afterEach(async () => {
  await act(async () => root?.unmount())
  host.remove()
  setBroadcastMode(false)
})

function paneStore(sessionId: string | null) {
  return createWorkspaceStore({
    ...createWorkspaceState(),
    teamsKnown: true,
    teamScope: teamScopeOf('team-1'),
    sessionId,
  })
}

async function mount(left: string | null = 'proposal', right: string | null = 'costs') {
  const stores = new Map<string, WorkspaceStore>([
    ['a', paneStore(left)],
    ['b', paneStore(right)],
  ])
  const calls: unknown[][] = []
  let preview: DropPreview | null = null

  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () =>
    root!.render(
      <SplitDropOverlay
        rects={rects}
        placed={new Map(rects.map((rect) => [rect.id, rect]))}
        onPreview={(action) => {
          preview = typeof action === 'function' ? action(preview) : action
        }}
        stores={stores}
        split={(...args) => {
          calls.push(['split', ...args])

          return 'c'
        }}
        place={(...args) => calls.push(['place', ...args])}
      />,
    ),
  )

  return { stores, calls, preview: () => preview }
}

function fire(node: EventTarget, type: string, data: Record<string, string>, x = 0, y = 0) {
  const event = new window.Event(type, { bubbles: true, cancelable: true })

  for (const [key, value] of Object.entries({
    dataTransfer: {
      types: Object.keys(data),
      getData: (name: string) => (type === 'dragover' ? '' : (data[name] ?? '')),
      dropEffect: 'none',
    },
    clientX: x,
    clientY: y,
    relatedTarget: null,
  }))
    Object.defineProperty(event, key, { value })
  node.dispatchEvent(event)

  return event
}

const chat = (sessionId: string, teamId = 'team-1') => ({
  [SESSION_DRAG_TYPE]: JSON.stringify({ sessionId, teamId }),
})
// The overlay is 1000×1000, so panes a and b are its left and right halves.
const CENTER = { a: [250, 500], b: [750, 500] } as const

async function start(data: Record<string, string>, source: EventTarget = window) {
  await act(async () => {
    fire(source, 'dragstart', data)
    await new Promise((resolve) => setTimeout(resolve, 5))
  })
  const overlay = host.firstElementChild as HTMLElement

  overlay.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 1000 }) as DOMRect

  return overlay
}

async function over(node: EventTarget, data: Record<string, string>, [x, y]: readonly number[]) {
  let accepted = false

  await act(async () => {
    accepted = fire(node, 'dragover', data, x, y).defaultPrevented
  })

  return accepted
}

async function drop(node: EventTarget, data: Record<string, string>, [x, y]: readonly number[]) {
  await act(async () => void fire(node, 'drop', data, x, y))
}

test('the centre of another pane names both conversations and the drop swaps them', async () => {
  const view = await mount()
  const overlay = await start(chat('proposal'))

  assert.equal(await over(overlay, chat('proposal'), CENTER.b), true)
  assert.equal(
    overlay.textContent,
    '“\u2068Proposal\u2069” and “\u2068Costs\u2069” will swap places.',
  )
  assert.deepEqual(view.preview(), { target: 'b', zone: 'center', pane: 'a' })
  await drop(overlay, chat('proposal'), CENTER.b)
  assert.deepEqual(view.calls, [['place', 'b', 'a', 'center']])
  assert.equal(view.preview(), null)
  assert.equal(host.textContent, '')
})

test('a conversation not open yet keeps "Open here" and opens in that pane', async () => {
  const view = await mount()
  const overlay = await start(chat('long'))

  await over(overlay, chat('long'), CENTER.b)
  assert.equal(overlay.textContent, 'Open here')
  await drop(overlay, chat('long'), CENTER.b)
  assert.equal(view.stores.get('b')!.getState().sessionId, 'long')
  assert.deepEqual(view.calls, [['place', 'b', 'b', 'center']])
})

test('dropping a conversation on its own pane does nothing, centre or edge', async () => {
  const view = await mount()
  const overlay = await start(chat('proposal'))

  for (const point of [CENTER.a, [10, 500]] as const) {
    assert.equal(await over(overlay, chat('proposal'), point), false)
    assert.equal(overlay.textContent, '')
    assert.equal(view.preview(), null)
  }
  await drop(overlay, chat('proposal'), CENTER.a)
  assert.deepEqual(view.calls, [])
})

test('an edge splits a new conversation and moves an open one', async () => {
  const view = await mount()
  let overlay = await start(chat('long'))

  await over(overlay, chat('long'), [990, 500])
  assert.equal(overlay.textContent, 'Split right')
  await drop(overlay, chat('long'), [990, 500])
  overlay = await start(chat('proposal'))
  await over(overlay, chat('proposal'), [990, 500])
  assert.equal(overlay.textContent, 'Split right')
  assert.deepEqual(view.preview(), { target: 'b', zone: 'right', pane: 'a' })
  await drop(overlay, chat('proposal'), [990, 500])
  assert.deepEqual(view.calls, [
    ['split', 'right', 'b', { sessionId: 'long', teamId: 'team-1' }],
    ['place', 'b', 'a', 'right'],
  ])
})

test('a pane that changes conversation during the drag changes the hint and the drop', async () => {
  const view = await mount()
  const overlay = await start(chat('long'))

  await over(overlay, chat('long'), CENTER.b)
  assert.equal(overlay.textContent, 'Open here')
  view.stores.get('a')!.actions.selectSession('long')
  await over(overlay, chat('long'), CENTER.b)
  assert.match(overlay.textContent, /will swap places/)
  view.stores.get('b')!.actions.selectSession('long')
  await drop(overlay, chat('long'), CENTER.b)
  assert.deepEqual(view.calls, [])
})

test('the same session id of another team is not the open conversation', async () => {
  await mount()
  const overlay = await start(chat('proposal', 'team-2'))

  await over(overlay, chat('proposal', 'team-2'), CENTER.b)
  assert.equal(overlay.textContent, 'Open here')
})

test('presentation mode never writes a title, on screen or for a screen reader', async () => {
  setBroadcastMode(true)
  await mount()
  const overlay = await start(chat('proposal'))

  await over(overlay, chat('proposal'), CENTER.b)
  assert.equal(overlay.textContent, 'These two panes will swap places.')
  assert.doesNotMatch(overlay.outerHTML, /Proposal|Costs/)
})

test('a missing name or a main page falls back to neutral text', async () => {
  const view = await mount('proposal', 'unlisted')
  const overlay = await start(chat('proposal'))

  await over(overlay, chat('proposal'), CENTER.b)
  assert.equal(overlay.textContent, 'These two panes will swap places.')
  view.stores.get('b')!.actions.selectSession('costs')
  view.stores.get('b')!.actions.openMainPage('team-1', (tab) => tab)
  await over(overlay, chat('proposal'), [749, 500])
  assert.equal(overlay.textContent, 'These two panes will swap places.')
})

test('long names are cut', async () => {
  await mount('long', 'costs')
  const overlay = await start(chat('long'))

  await over(overlay, chat('long'), CENTER.b)
  assert.match(overlay.textContent, /Quarterly planning[^⁩]*…/)
  assert.doesNotMatch(overlay.textContent, /cooperative nearby/)
})

test('the pane grip swaps with both names', async () => {
  const view = await mount()
  const grip = document.createElement('div')
  const section = document.createElement('section')

  section.dataset.workspaceSplitPane = 'a'
  section.append(grip)
  document.body.append(section)
  const data = { [PANE_DRAG_TYPE]: 'a' }
  const overlay = await start(data, grip)

  assert.equal(await over(overlay, data, CENTER.a), false)
  await over(overlay, data, CENTER.b)
  assert.match(overlay.textContent, /Proposal.*Costs.*swap places/)
  await drop(overlay, data, CENTER.b)
  assert.deepEqual(view.calls, [['place', 'b', 'a', 'center']])
  section.remove()
})

test('leaving or cancelling clears the preview', async () => {
  const view = await mount()
  const overlay = await start(chat('proposal'))

  await over(overlay, chat('proposal'), CENTER.b)
  await act(async () => void fire(overlay, 'dragleave', chat('proposal')))
  assert.equal(view.preview(), null)
  assert.equal(overlay.textContent, '')
  await over(overlay, chat('proposal'), CENTER.b)
  await act(async () => void fire(window, 'dragend', {}))
  assert.equal(view.preview(), null)
  assert.equal(host.textContent, '')
})

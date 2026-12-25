import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type {
  LocalPortsSnapshot,
  LocalProcessActionRequest,
} from '../../../shared/types/local-diagnostics-types'

const queries: boolean[] = []
const actions: LocalProcessActionRequest[] = []
const empty: LocalPortsSnapshot = { status: 'ok', revision: 1, capturedAt: 0, listeners: [] }
let snapshot = empty

mock.module('../../api', () => ({
  api: {
    localDiagnosticsListPorts: (fresh: boolean) => {
      queries.push(fresh)

      return Promise.resolve(snapshot)
    },
    localDiagnosticsAction: (request: LocalProcessActionRequest) => {
      actions.push(request)
      snapshot = { ...empty, revision: snapshot.revision + 1 }

      return Promise.resolve({ ok: true })
    },
  },
}))

const { LocalPortsPanel } = await import('./LocalPortsPanel')

async function render() {
  const dom = new Window()

  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(<LocalPortsPanel />))

  return { container, unmount: () => act(() => root.unmount()) }
}

test('renders partial data and authorizes only its actionable row, then inspects again after stopping', async () => {
  queries.length = 0
  actions.length = 0
  snapshot = {
    ...empty,
    status: 'partial',
    listeners: [
      {
        address: '::1',
        port: 5173,
        family: 'ipv6',
        pid: 324,
        name: 'node',
        ownership: 'managed',
        terminalId: 'tab-a',
        processId: 'capability',
        canTerminate: true,
      },
      {
        address: '127.0.0.1',
        port: 8080,
        family: 'ipv4',
        pid: 999,
        name: 'python',
        ownership: 'external',
        canTerminate: false,
      },
      {
        address: '*',
        port: 9000,
        family: 'unknown',
        pid: null,
        name: null,
        ownership: 'unknown',
        canTerminate: false,
      },
    ],
  }
  const { container, unmount } = await render()

  try {
    assert.match(container.textContent, /\[::1\]:5173/)
    assert.match(container.textContent, /Terminal tab-a/)
    assert.match(container.textContent, /Some local listeners/)
    assert.match(container.textContent, /started outside the app/)
    const buttons = [...container.querySelectorAll('button')].filter(
      (button) => button.textContent === 'Stop process',
    )

    assert.equal(buttons.length, 1)
    await act(async () => buttons[0].click())
    assert.deepEqual(actions, [{ processId: 'capability', action: 'terminate' }])
    assert.deepEqual(queries, [false, true])
    assert.match(container.textContent, /No TCP listeners found/)
  } finally {
    await unmount()
  }
})

test('an unavailable inspection reports its failure instead of displaying the empty state', async () => {
  snapshot = { ...empty, status: 'unavailable' }
  const { container, unmount } = await render()

  try {
    assert.match(container.textContent, /Could not inspect local ports/)
    assert.doesNotMatch(container.textContent, /No TCP listeners found/)
  } finally {
    await unmount()
  }
})

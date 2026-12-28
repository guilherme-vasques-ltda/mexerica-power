import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type {
  LocalProcessActionRequest,
  ProcessActionResult,
} from '../../../shared/types/local-diagnostics-types'

const requests: LocalProcessActionRequest[] = []
let response: ProcessActionResult = { ok: false, reason: 'cancelled' }

mock.module('../../api', () => ({
  api: {
    localDiagnosticsAction: (request: LocalProcessActionRequest) => {
      requests.push(request)

      return Promise.resolve(response)
    },
  },
}))

const { LocalProcessActions } = await import('./LocalProcessActions')

test('actions respect capabilities, cancel silently and announce stale processes', async () => {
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
  const action = { processId: 'owned', canPause: false, canTerminate: true }

  try {
    await act(() => root.render(<LocalProcessActions process={action} />))
    assert.doesNotMatch(container.textContent, /Pause|Resume/)
    const stop = container.querySelector('button')

    assert.equal(stop?.textContent, 'Stop process')
    await act(async () => stop?.click())
    assert.equal(container.querySelector('[role="status"]'), null)
    response = { ok: false, reason: 'stale-process' }
    await act(async () => stop?.click())
    assert.match(
      container.querySelector('[role="status"]')?.textContent ?? '',
      /Process no longer available/,
    )
    assert.deepEqual(requests, [
      { processId: 'owned', action: 'terminate' },
      { processId: 'owned', action: 'terminate' },
    ])
    await act(() =>
      root.render(<LocalProcessActions process={{ canPause: false, canTerminate: false }} />),
    )
    assert.equal(container.querySelector('button'), null)
  } finally {
    await act(() => root.unmount())
  }
})

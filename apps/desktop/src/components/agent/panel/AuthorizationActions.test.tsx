import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { AuthorizationApprovalActions } from './AuthorizationActions'
import { AuthorizationActionContext } from './parts'

import type { NativeCuaApprovalSummary } from '../../../api/agent-chat-types'

test('native approval shows the pending summary before enabling approval', async () => {
  const dom = new Window()
  const globals = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const descriptors = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')
  const summary = Promise.withResolvers<NativeCuaApprovalSummary>()
  const fetched: string[] = []
  const decisions: string[] = []

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(() =>
      root.render(
        <AuthorizationActionContext.Provider
          value={{
            activeToolCallId: 'call',
            readOnly: false,
            decide: (_, answer) => decisions.push(answer),
            loadNativeCuaSummary: (id) => {
              fetched.push(id)

              return summary.promise
            },
          }}
        >
          <AuthorizationApprovalActions toolCallId="call" nativeApprovalId="wait" />
        </AuthorizationActionContext.Provider>,
      ),
    )
    let approve = container.querySelector('button')

    assert.deepEqual(fetched, ['wait'])
    assert.equal(approve?.disabled, true)
    assert.equal(container.querySelectorAll('button')[1]?.disabled, false)
    await act(async () =>
      summary.resolve({
        tool: 'mac_press_key',
        pid: 321,
        key: 'enter',
        modifiers: ['control', 'shift'],
      }),
    )
    approve = container.querySelector('button')
    assert.match(container.textContent ?? '', /Press a key/)
    assert.doesNotMatch(container.textContent ?? '', /mac_press_key/)
    assert.match(container.textContent ?? '', /321/)
    assert.match(container.textContent ?? '', /control \+ shift \+ enter/)
    assert.equal(approve?.disabled, false)
    await act(async () => approve?.click())
    assert.deepEqual(decisions, ['once'])
  } finally {
    await act(() => root.unmount())
    for (const [key, descriptor] of descriptors)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    await dom.close()
  }
})

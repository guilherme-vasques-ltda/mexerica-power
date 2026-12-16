import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { AuthorizationApprovalActions } from '../../components/agent/panel/AuthorizationActions'
import { AuthorizationActionContext } from '../../components/agent/panel/parts'

import { writeDoubtApprovalCopy } from './write-doubt-copy'

test('writeDoubtApprovalCopy returns localized warnings for EN and pt-BR', () => {
  assert.match(writeDoubtApprovalCopy('en'), /interrupted with an uncertain outcome/i)
  assert.match(writeDoubtApprovalCopy('pt-BR'), /interrompida com resultado incerto/i)
})

test('AuthorizationApprovalActions renders interrupted_write_doubt with Approve once and Deny only', async () => {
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

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(() =>
      root.render(
        <AuthorizationActionContext.Provider
          value={{
            activeToolCallId: 'call-doubt',
            readOnly: false,
            decide: () => undefined,
          }}
        >
          <AuthorizationApprovalActions toolCallId="call-doubt" reason="interrupted_write_doubt" />
        </AuthorizationActionContext.Provider>,
      ),
    )
    const buttons = [...container.querySelectorAll('button')].map((b) => b.textContent?.trim())

    assert.match(container.textContent ?? '', /interrupted with an uncertain outcome/i)
    assert.deepEqual(buttons, ['Approve once', 'Deny'])
  } finally {
    await act(() => root.unmount())
    for (const [key, descriptor] of descriptors)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    await dom.close()
  }
})

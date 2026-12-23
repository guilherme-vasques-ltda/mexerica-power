// Copyright 2026 Guilherme Vasques Ltda. SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DisconnectResult } from './contract'

const dom = new Window({ url: 'http://localhost' })
let result: DisconnectResult = 'unlinked'

Object.assign(dom, {
  SyntaxError,
  api: {
    mexericaWhatsapp: () => Promise.resolve({ number: { state: 'off' }, result }),
  },
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}
mock.module('posthog-js', () => ({ default: {} }))

const { createRoot } = await import('react-dom/client')
const { toastManager } = await import('../../components/ui/toast')
const { waText } = await import('./texts')
const { useWhatsappChange } = await import('./use-whatsapp')

test('a disconnect says what is left to do, and stays when data is still on the bot computer', async () => {
  const shown: { title?: unknown; timeout?: number }[] = []
  let change: ReturnType<typeof useWhatsappChange> | undefined

  toastManager.add = (options) => {
    shown.push(options)

    return ''
  }

  function Probe() {
    change = useWhatsappChange('team', 'bot')

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const notes = async (answer: DisconnectResult) => {
    result = answer
    shown.length = 0
    await act(() => change!.mutateAsync({ kind: 'disconnect', local: true }))

    return shown.slice(1)
  }

  await act(() => root.render(<Probe />))
  try {
    assert.deepEqual(await notes('unlinked'), [])
    assert.deepEqual(
      (await notes('stopped')).map(({ title }) => title),
      [waText.removeOnPhone()],
    )
    assert.deepEqual(
      (await notes('content-left')).map(({ title, timeout }) => [title, timeout]),
      [[waText.contentLeft(), 0]],
    )
  } finally {
    await act(() => root.unmount())
  }
})

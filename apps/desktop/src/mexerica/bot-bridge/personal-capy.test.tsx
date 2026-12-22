import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'
import type { Captain } from './personal-capy-queries'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
dom.localStorage.setItem('nuphos.locale', 'en')
const { createRoot } = await import('react-dom/client')
const { CapyHistory } = await import('./PersonalCapyDetails')
const { queryClient } = await import('../../lib/query/client')
const { capyConnectionState } = await import('./personal-capy-session')
const captain: Captain = {
  id: 'jam_example',
  projectId: 'orchard',
  name: 'Orchard',
  status: 'working',
  description: '',
}

test('an uncertain send is retried manually, once, without an optimistic message or a saved draft', async () => {
  const scope = {
    teamId: 'team',
    userId: 'user',
    epoch: 1,
    connectionVersion: capyConnectionState().version,
  }
  const attempts: string[] = []
  const items: unknown[] = []
  let revoked = false

  Object.assign(dom, {
    api: {
      mexericaBotBridge: async (_team: string, op: BridgeOp) => {
        if (revoked) throw new Error('Unavailable')
        if (op.kind === 'capy-history')
          return { captain, items: [...items], cursor: null, beforeCursor: null }
        assert.equal(op.kind, 'capy-send')
        assert.equal(op.captain, captain.id)
        assert.equal(op.text, 'Check stock')
        attempts.push(op.clientKey)
        if (attempts.length === 1) throw new Error('No confirmation')

        return { id: 'sent', deduped: true }
      },
    },
  })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const flush = () =>
    act(async () => {
      await Bun.sleep(15)
    })
  const refresh = async () => {
    await act(async () => {
      await queryClient.invalidateQueries()
    })
    await flush()
  }

  try {
    await act(() =>
      root.render(createElement(CapyHistory, { scope, captain, revision: 'a'.repeat(64) })),
    )
    await flush()
    const input = container.querySelector('textarea')
    const form = container.querySelector('form')

    assert(input && form)
    assert.equal(container.querySelector('select'), null)
    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
        input,
        'Check stock',
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    const submit = () =>
      form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))

    await act(() => {
      submit()
      submit()
    })
    await flush()
    assert.equal(attempts.length, 1)
    assert.equal(input.value, 'Check stock')
    assert.match(container.textContent, /Try again/)
    assert.match(container.querySelector('[role="alert"]')?.textContent ?? '', /Could not confirm/)
    await act(() => {
      submit()
    })
    await flush()
    assert.equal(attempts.length, 2)
    assert.equal(attempts[0], attempts[1])
    assert.equal(input.value, '')
    assert.match(container.textContent, /Queued/)
    assert.equal(container.querySelectorAll('li').length, 0)
    items.push(
      { id: 'sent', source: 'user', text: 'Check stock' },
      { id: 'reply', source: 'assistant', text: 'All set' },
    )
    await refresh()
    assert.equal(container.querySelectorAll('li').length, 2)
    assert.doesNotMatch(container.textContent, /Queued/)
    revoked = true
    await refresh()
    assert.equal(container.querySelector('textarea'), null)
    assert.doesNotMatch(container.textContent, /Check stock|All set/)
    assert.doesNotMatch(
      JSON.stringify([dom.localStorage, dom.sessionStorage]),
      /Check stock|All set/,
    )
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }
})

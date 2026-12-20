// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { PluginOp } from './contract'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')
const { ConnectForm } = await import('./ConnectForm')

const input = (container: HTMLElement, label: string) =>
  Array.from(container.querySelectorAll('label'))
    .find((item) => item.textContent?.startsWith(label))
    ?.querySelector('input') as HTMLInputElement

async function type(field: HTMLInputElement, value: string) {
  await act(() => {
    const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!

    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
}

test('the Cloudroom form asks for address, token and workspace, with the agent optional', async () => {
  const ops: PluginOp[] = []
  const container = dom.document.createElement('div') as unknown as HTMLElement

  dom.document.body.append(container as never)
  const root = createRoot(container)

  await act(() =>
    root.render(
      createElement(ConnectForm, {
        providers: ['cloudroom'],
        bots: [],
        busy: false,
        onConnect: (op) => {
          ops.push(op)

          return Promise.resolve()
        },
        onCancel: () => {},
      }),
    ),
  )
  try {
    assert.equal(input(container, 'Cloudroom address').required, true)
    assert.equal(input(container, 'Cloudroom address').type, 'url')
    assert.equal(input(container, 'API token').type, 'password')
    assert.equal(input(container, 'Execution provider').required, false)
    assert.equal(input(container, 'T3 MCP endpoint'), undefined)
    assert.match(container.textContent ?? '', /private network or VPN, is out of reach/)
    await type(input(container, 'Project alias'), 'Checkout')
    await type(input(container, 'Workspace'), 'checkout')
    await type(input(container, 'Cloudroom address'), 'https://core.example.test')
    await type(input(container, 'API token'), 'test-token')
    await type(input(container, 'Execution provider'), 'codex')
    await act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }) as never)
      await Promise.resolve()
    })
    assert.deepEqual(ops, [
      {
        kind: 'connect',
        name: 'Checkout',
        target: {
          provider: 'cloudroom',
          project: 'checkout',
          agent: 'codex',
          endpoint: 'https://core.example.test',
        },
        token: 'test-token',
        grants: {},
      },
    ])
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})

import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

// Run with: cd apps/desktop && bun test src/mexerica/vault-restart/VaultRestart.test.tsx
// Fictional person and answers (MEP-539).

await import('../../i18n')
const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const calls: unknown[][] = []
let offered = true
let retiredHere = false

Object.assign(dom, {
  api: {
    vaultRestartAvailable: async () => offered,
    vaultRestartNotice: async () =>
      offered ? { generation: 1, restartedAt: '2026-01-01T00:00:00.000Z', retiredHere } : null,
    vaultRestartStart: async (method: string) => {
      calls.push(['start', method])

      return { steps: ['password'], done: false }
    },
    vaultRestartAnswer: async (answers: object) => {
      calls.push(['answer', answers])

      return { steps: [], done: true }
    },
    vaultRestartEmailCode: async () => {},
    vaultRestartFinish: async (endOthers: boolean) => {
      calls.push(['finish', endOthers])

      return { generation: 1, sessionsEnded: 2 }
    },
    vaultRestartRecover: async () => false,
    vaultRestartCancel: async () => {
      calls.push(['cancel'])
    },
  },
})

const { VaultRestart, VaultRestartNotice } = await import('./VaultRestart')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20))
  })

async function render(node: React.ReactNode) {
  const host = document.createElement('div')

  document.body.append(host as never)
  const root = createRoot(host as never)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, node))
  })
  await settle()

  return { host, root }
}

const button = (host: { querySelectorAll: (s: string) => ArrayLike<unknown> }, text: string) =>
  Array.from(host.querySelectorAll('button') as ArrayLike<HTMLButtonElement>).find(
    (b) => b.textContent === text,
  )!

async function click(element: unknown) {
  await act(async () => {
    ;(element as HTMLElement).click()
  })
  await settle()
}

test('a server that does not offer it shows nothing', async () => {
  offered = false
  const { host, root } = await render(
    createElement(
      'div',
      null,
      createElement(VaultRestart, { userId: 'u1' }),
      createElement(VaultRestartNotice, { userId: 'u1' }),
    ),
  )

  assert.equal(host.textContent, '')
  root.unmount()
  offered = true
})

test('the loss is read and accepted before confirming, then a password, then the new Vault', async () => {
  calls.length = 0
  const { host, root } = await render(createElement(VaultRestart, { userId: 'u1' }))

  await click(button(host, 'Start the Vault again'))
  assert.ok(host.textContent?.includes('Computers and Boxes that read your Vault lose access too.'))
  assert.ok(host.textContent?.includes('no device can open them any more'))
  const proceed = button(host, 'Continue')

  assert.equal(proceed.disabled, true)
  const [endOthers, understood] = Array.from(
    host.querySelectorAll('[role="checkbox"]') as ArrayLike<HTMLElement>,
  )

  assert.equal(endOthers.getAttribute('aria-checked'), 'true')
  await click(understood.closest('label'))
  await click(button(host, 'Continue'))
  await click(button(host, 'Password'))
  assert.deepEqual(calls.at(-1), ['start', 'password'])
  const input = host.querySelector('input[type="password"]') as unknown as HTMLInputElement

  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!

    set.call(input, 'fictional')
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
  await act(async () => {
    ;(host.querySelector('form') as unknown as HTMLFormElement).dispatchEvent(
      new dom.Event('submit', { bubbles: true, cancelable: true }) as never,
    )
  })
  await settle()
  assert.deepEqual(calls.at(-1), ['answer', { password: 'fictional' }])
  await click(button(host, 'Start the Vault again'))
  assert.deepEqual(calls.at(-1), ['finish', true])
  assert.ok(
    host.textContent?.includes('2 other sessions were signed out. You are still signed in here.'),
  )
  root.unmount()
})

test('a retired device is told so', async () => {
  retiredHere = true
  const { host, root } = await render(createElement(VaultRestartNotice, { userId: 'u2' }))

  assert.ok(host.textContent?.includes('This computer is no longer in it.'))
  root.unmount()
  retiredHere = false
})

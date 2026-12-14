import { expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { VaultDevice } from '../types/vault'

// Run with: cd apps/desktop && bun test src/mexerica/ConfirmVaultDevice.test.tsx

await import('../i18n')
const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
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

const confirmedHere = ['laptop']
const calls: unknown[][] = []

Object.assign(dom, {
  api: {
    vaultConfirmedDevices: async () => [...confirmedHere],
    vaultConfirmDevice: async (id: string, print: string) => {
      calls.push([id, print])
      confirmedHere.push(id)

      return 1
    },
  },
})

const { ConfirmVaultDevice } = await import('./ConfirmVaultDevice')
const { createRoot } = await import('react-dom/client')

const mine: VaultDevice = { id: 'laptop', name: 'Notebook', state: 'enrolled', fingerprint: 'aaaa' }
const phone: VaultDevice = { id: 'phone', name: 'Celular', state: 'enrolled', fingerprint: 'bbbb' }
const settle = () => act(async () => new Promise((r) => setTimeout(r, 20)))

async function render(device: VaultDevice, me: VaultDevice | undefined = mine) {
  const host = document.createElement('div')

  document.body.append(host as never)
  const root = createRoot(host as never)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(ConfirmVaultDevice, { userId: 'u1', device, mine: me }),
      ),
    )
  })
  await settle()

  return { host, root }
}

test('nothing is asked for this device, a pending one, or from a device not in the vault yet', async () => {
  for (const [device, me] of [
    [mine, mine],
    [{ ...phone, state: 'pending' as const }, mine],
    [phone, { ...mine, state: 'pending' as const }],
  ] as const) {
    const { host, root } = await render(device, me)

    expect(host.textContent).toBe('')
    root.unmount()
  }
})

test('a device not confirmed here asks for the same code on both screens, then is confirmed', async () => {
  const { host, root } = await render(phone)

  expect(host.textContent).toContain('Not confirmed on this device')
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Confirm')

  await act(async () => {
    ;(button as unknown as HTMLButtonElement).click()
  })
  await settle()
  const dialog = document.body.textContent ?? ''

  expect(dialog).toContain('check that it shows this same code')
  expect(dialog).toContain('bbbb')
  const match = [...document.body.querySelectorAll('button')].find(
    (b) => b.textContent === 'They match',
  )

  await act(async () => {
    ;(match as unknown as HTMLButtonElement).click()
  })
  await settle()
  expect(calls).toEqual([['phone', 'bbbb']])
  expect(host.textContent).toBe('')
  root.unmount()
})

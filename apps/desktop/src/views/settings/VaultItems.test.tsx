import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

// Run with: cd apps/desktop && bun test src/views/settings/VaultItems.test.tsx
// Fictional items, devices and values; the device's answer is a stand-in (MEP-1568).

await import('../../i18n')
const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { api } = await import('../../api')
const { toast } = await import('../../components/ui/toast')
const { VAULT_CONFIRM_DECLINED } = await import('../../mexerica/vault-confirm-contract')
const { VaultItems } = await import('./VaultItems')

const declined = new Error(
  `Error invoking remote method 'vault:get': Error: ${VAULT_CONFIRM_DECLINED}`,
)
const original = {
  items: api.vaultItems,
  get: api.vaultGet,
  share: api.vaultShare,
  apiError: toast.apiError,
}
const toasts: string[] = []

afterEach(() => {
  api.vaultItems = original.items
  api.vaultGet = original.get
  api.vaultShare = original.share
  toast.apiError = original.apiError
  toasts.length = 0
})

const device = (id: string, name: string) => ({
  id,
  name,
  state: 'enrolled' as const,
  computer: false,
  fingerprint: `FP-${id}`,
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))

async function render() {
  api.vaultItems = async () => [
    { name: 'stripe', updatedAt: '2026-12-01T00:00:00Z', deviceIds: ['mac'] },
  ]
  toast.apiError = ((title: string) => {
    toasts.push(title)
  }) as typeof toast.apiError
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(VaultItems, {
          userId: 'u-fixture',
          thisDeviceId: 'mac',
          devices: [device('mac', 'This Mac'), device('studio', 'Studio Mac')],
        }),
      ),
    )
  })
  await settle()
  const button = (text: string) => {
    const found = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === text,
    )

    assert.ok(found, `a ${text} button`)

    return found as unknown as HTMLButtonElement
  }

  return {
    container,
    button,
    unmount: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}

test('Show confirmed on the device shows the value', async () => {
  const view = await render()

  api.vaultGet = async () => 'fixture-value'
  await act(async () => view.button('Show').click())
  assert.match(view.container.textContent ?? '', /fixture-value/)
  assert.ok(view.button('Hide'))
  assert.deepEqual(toasts, [])
  await view.unmount()
})

test('Show cancelled or refused on the device shows nothing and raises no toast', async () => {
  const view = await render()

  api.vaultGet = async () => {
    throw declined
  }
  await act(async () => view.button('Show').click())
  assert.doesNotMatch(view.container.textContent ?? '', /fixture-value/)
  assert.ok(view.button('Show'))
  assert.deepEqual(toasts, [])
  await view.unmount()
})

test('a real failure to open the item still raises its toast', async () => {
  const view = await render()

  api.vaultGet = async () => {
    throw new Error('boom')
  }
  await act(async () => view.button('Show').click())
  assert.deepEqual(toasts, ['Could not open the item'])
  await view.unmount()
})

test('sharing with another device not confirmed changes nothing and says nothing', async () => {
  const view = await render()
  const shared: string[][] = []

  api.vaultShare = async (_name, ids) => {
    shared.push(ids)
    throw declined
  }
  // The item row's chip, after the new item form's own picker.
  const trigger = Array.from(view.container.querySelectorAll('[aria-label="Shared with"]')).at(-1)

  assert.ok(trigger)
  await act(async () => (trigger as unknown as HTMLElement).click())
  const box = dom.document.body.querySelector('[role="checkbox"][aria-label="Studio Mac"]')

  assert.ok(box)
  await act(async () => (box as unknown as HTMLElement).click())
  await settle()
  assert.deepEqual(shared, [['mac', 'studio']])
  assert.doesNotMatch(dom.document.body.textContent, /Could not update sharing/)
  assert.deepEqual(toasts, [])
  await view.unmount()
})

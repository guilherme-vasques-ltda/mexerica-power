// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useRef } from 'react'

import type { ReactNode } from 'react'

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
const { PastedSecretChips } = await import('./PastedSecretChips')
const { usePastedSecretGuard } = await import('./usePastedSecretGuard')
const { api } = await import('../../api')

// Constructed at runtime so static secret scanners do not flag test fixtures.
const openRouterKey = ['sk', 'or', 'v1', 'a1b2c3d4'.repeat(8)].join('-')
const stripeKey = ['sk', 'live', 'aB1CD2eF3GH4iJ5KL6mN7OP8qR9S'].join('_')

async function render(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(node)
  })

  return {
    container,
    async rerender(next: ReactNode) {
      await act(async () => {
        root.render(next)
      })
    },
    async unmount() {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}

function buttonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.trim() === text)
}

test('renders chips, masks values by default, toggles visibility, renames on Enter, and confirms plain paste', async () => {
  const renamed: [number, string][] = []
  const pastedPlain: number[] = []
  const removed: number[] = []
  let discarded = 0
  let saved = 0

  const view = await render(
    createElement(PastedSecretChips, {
      items: [
        {
          id: 1,
          name: 'OPENROUTER_API_KEY',
          value: openRouterKey,
          text: `OPENROUTER_API_KEY=${openRouterKey}`,
        },
      ],
      vaultNames: new Set(),
      busy: false,
      onRename: (id, name) => renamed.push([id, name]),
      onRemove: (id) => removed.push(id),
      onPastePlain: (id) => pastedPlain.push(id),
      onSaveAll: () => saved++,
      onDiscardAll: () => discarded++,
    }),
  )

  try {
    const chip = buttonByText(view.container, 'OPENROUTER_API_KEY')

    assert.ok(chip)
    assert.ok(!dom.document.body.textContent?.includes(openRouterKey))

    await act(async () => chip.click())
    const expectedMask = `•••• •••• ${openRouterKey.slice(-4)}`

    assert.ok(dom.document.body.textContent?.includes(expectedMask))
    assert.ok(!dom.document.body.textContent?.includes(openRouterKey))
    assert.ok(!dom.document.body.textContent?.includes('24h'))

    const toggle = dom.document.body.querySelector<HTMLButtonElement>(
      'button[aria-pressed="false"]',
    )

    assert.ok(toggle)
    await act(async () => toggle.click())
    assert.equal(toggle.getAttribute('aria-pressed'), 'true')
    assert.ok(dom.document.body.textContent?.includes(openRouterKey))

    const input = dom.document.body.querySelector<HTMLInputElement>('input')

    assert.ok(input)
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

      setter?.call(input, 'NEW_ROUTER_KEY')
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
      input.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    assert.deepEqual(renamed, [[1, 'NEW_ROUTER_KEY']])

    const pasteBtn = buttonByText(dom.document.body, 'Paste as text')

    assert.ok(pasteBtn)
    await act(async () => pasteBtn.click())
    assert.deepEqual(pastedPlain, [])
    const confirmBtn = buttonByText(dom.document.body, 'Paste as text')

    assert.ok(confirmBtn)
    await act(async () => confirmBtn.click())
    assert.deepEqual(pastedPlain, [1])

    const removeBtn = buttonByText(view.container, 'Discard')

    assert.ok(removeBtn)
    await act(async () => removeBtn.click())
    assert.equal(discarded, 1)

    const saveBtn = buttonByText(view.container, 'Save to Vault')

    assert.ok(saveBtn)
    assert.equal(saveBtn.disabled, false)
    await act(async () => saveBtn.click())
    assert.equal(saved, 1)
    assert.deepEqual(removed, [])
  } finally {
    await view.unmount()
  }
})

test('disables save when duplicates exist in Vault or batch', async () => {
  const view = await render(
    createElement(PastedSecretChips, {
      items: [
        { id: 1, name: 'VAULT_KEY', value: openRouterKey, text: openRouterKey },
        { id: 2, name: 'DUP_KEY', value: stripeKey, text: stripeKey },
        { id: 3, name: 'DUP_KEY', value: openRouterKey, text: openRouterKey },
      ],
      vaultNames: new Set(['VAULT_KEY']),
      busy: false,
      onRename: () => {},
      onRemove: () => {},
      onPastePlain: () => {},
      onSaveAll: () => {},
      onDiscardAll: () => {},
    }),
  )

  try {
    const saveBtn = buttonByText(view.container, 'Save all to Vault (3)')

    assert.ok(saveBtn)
    assert.equal(saveBtn.disabled, true)
    assert.equal(view.container.querySelectorAll('svg.text-warning').length, 3)
  } finally {
    await view.unmount()
  }
})

test('hook intercepts batch paste without storing in storage/editor, supports Cmd/Ctrl+Shift+V bypass, partial failure, and clears on discard/unmount', async () => {
  const origStatus = api.vaultStatus
  const origItems = api.vaultItems
  const origSet = api.vaultSet
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let guardApi: ReturnType<typeof usePastedSecretGuard> | null = null
  let editorEl: HTMLDivElement | null = null

  api.vaultStatus = async () =>
    ({ thisDeviceId: 'dev-1', devices: [{ id: 'dev-1', state: 'enrolled' }] }) as never
  api.vaultItems = async () => []
  api.vaultSet = async (name) => {
    if (name === 'FAIL_KEY') throw new Error('boom')

    return undefined as never
  }

  function Harness({ draftKey }: { draftKey: string }) {
    const ref = useRef<HTMLDivElement | null>(null)
    const guard = usePastedSecretGuard(ref, () => {}, draftKey)

    guardApi = guard

    return createElement(
      'div',
      null,
      guard.chips,
      createElement('div', {
        ref: (el: HTMLDivElement | null) => {
          ref.current = el
          editorEl = el
        },
        contentEditable: true,
      }),
    )
  }

  const view = await render(
    createElement(QueryClientProvider, { client }, createElement(Harness, { draftKey: 'd1' })),
  )

  try {
    dom.localStorage.clear()
    dom.sessionStorage.clear()

    let remaining = ''

    await act(async () => {
      remaining = guardApi!.onPaste(`OK_KEY=${openRouterKey}\nhello\nFAIL_KEY=${stripeKey}`)
    })
    assert.equal(remaining, 'hello\n')
    assert.equal(dom.localStorage.length, 0)
    assert.equal(dom.sessionStorage.length, 0)
    assert.ok(!editorEl!.textContent?.includes(openRouterKey))
    assert.ok(buttonByText(view.container, 'OK_KEY'))
    assert.ok(buttonByText(view.container, 'FAIL_KEY'))

    const saveBtn = buttonByText(view.container, 'Save all to Vault (2)')

    assert.ok(saveBtn)
    await act(async () => {
      saveBtn.click()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    assert.equal(buttonByText(view.container, 'OK_KEY'), undefined)
    assert.ok(buttonByText(view.container, 'FAIL_KEY'))
    assert.ok(editorEl!.textContent?.includes('OK_KEY'))
    assert.ok(!editorEl!.textContent?.includes(openRouterKey))

    // Mutation cache must not retain secret values after settling.
    const serializedMutations = JSON.stringify(
      client
        .getMutationCache()
        .getAll()
        .map((m) => m.state),
    )

    assert.ok(!serializedMutations.includes(openRouterKey))
    assert.ok(!serializedMutations.includes(stripeKey))

    // Switching draftKey clears pending secrets from memory (they do not reappear on switch back).
    await view.rerender(
      createElement(QueryClientProvider, { client }, createElement(Harness, { draftKey: 'd2' })),
    )
    assert.equal(buttonByText(view.container, 'FAIL_KEY'), undefined)
    await view.rerender(
      createElement(QueryClientProvider, { client }, createElement(Harness, { draftKey: 'd1' })),
    )
    assert.equal(buttonByText(view.container, 'FAIL_KEY'), undefined)

    await act(async () => {
      guardApi!.onKeyDown({
        metaKey: true,
        ctrlKey: false,
        shiftKey: true,
        code: 'KeyV',
        key: 'м',
      } as never)
      remaining = guardApi!.onPaste(openRouterKey)
    })
    assert.equal(remaining, openRouterKey)
  } finally {
    api.vaultStatus = origStatus
    api.vaultItems = origItems
    api.vaultSet = origSet
    await view.unmount()
  }
})

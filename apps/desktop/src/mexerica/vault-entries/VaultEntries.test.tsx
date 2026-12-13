import assert from 'node:assert/strict'

import { expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { EntryForm as Form, EntryView } from './contract'

// Run with: cd apps/desktop && bun test src/mexerica/vault-entries/VaultEntries.test.tsx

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
const editing: EntryView = {
  id: 'e1',
  revision: 3,
  deviceIds: ['d1'],
  type: 'site',
  title: 'Banco X',
  alias: 'Banco X',
  shown: { site: 'https://banco.example', login: 'maria' },
  masked: ['password'],
}

Object.assign(dom, {
  api: {
    vaultEntriesAvailable: async () => true,
    vaultEntriesDocuments: async () => false,
    vaultEntriesList: async () => [],
    vaultEntriesRotate: async () => {
      calls.push(['rotate'])

      return 0
    },
    vaultEntrySave: async (form: Form, at: unknown) => {
      calls.push(['save', form, at])

      return { ok: true, id: 'e1', revision: 4 }
    },
    vaultItems: async () => [],
  },
})

const { VaultEntries } = await import('./VaultEntries')
const { EntryForm } = await import('./EntryForm')
const { createRoot } = await import('react-dom/client')

async function render(node: React.ReactNode) {
  const host = document.createElement('div')

  document.body.append(host as never)
  const root = createRoot(host as never)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, node))
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20))
  })

  return { host, root, client }
}

test('rotation runs when the Vault opens and again when a device leaves', async () => {
  calls.length = 0
  const { root, client } = await render(
    createElement(VaultEntries, { userId: 'u1', deviceIds: ['a', 'b'] }),
  )

  expect(calls.filter(([c]) => c === 'rotate')).toHaveLength(1)
  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(VaultEntries, { userId: 'u1', deviceIds: ['a'] }),
      ),
    )
    await new Promise((r) => setTimeout(r, 20))
  })
  expect(calls.filter(([c]) => c === 'rotate')).toHaveLength(2)
  root.unmount()
})

test('an edit sends a masked field left empty as null, so main keeps it; the alias says a Bot sees it', async () => {
  calls.length = 0
  const { host, root } = await render(
    createElement(EntryForm, { type: 'site', editing, onSaved: () => {}, onCancel: () => {} }),
  )

  assert.ok(host.textContent?.includes('This name is shown to the Bot'))
  assert.ok(host.textContent?.includes('Never sent to the AI'))
  const password = host.querySelector('input[type="password"]') as unknown as HTMLInputElement

  assert.equal(password.value, '')
  await act(async () => {
    ;(host.querySelector('form') as unknown as HTMLFormElement).dispatchEvent(
      new dom.Event('submit', { bubbles: true, cancelable: true }) as never,
    )
    await new Promise((r) => setTimeout(r, 20))
  })
  const [, form, at] = calls.find(([c]) => c === 'save')!

  expect(form).toEqual({
    type: 'site',
    title: 'Banco X',
    alias: 'Banco X',
    fields: { site: 'https://banco.example', login: 'maria', password: null },
  })
  expect(at).toEqual({ id: 'e1', revision: 3, deviceIds: ['d1'] })
  root.unmount()
})

test('the screens show the same fields, in the same order and visibility, as the schema', async () => {
  const { FIELDS } = await import('../../../electron/mexerica/vault-entries/schema.ts')
  const { ENTRY_FIELDS } = await import('./entryTypes')

  for (const [type, specs] of Object.entries(FIELDS))
    expect(
      ENTRY_FIELDS[type as keyof typeof ENTRY_FIELDS].map(({ id, masked, kind, required }) => ({
        id,
        masked,
        kind,
        required,
      })),
    ).toEqual(
      specs.map(({ id, visibility, kind, required }) => ({
        id,
        masked: visibility === 'masked',
        kind,
        required,
      })),
    )
})

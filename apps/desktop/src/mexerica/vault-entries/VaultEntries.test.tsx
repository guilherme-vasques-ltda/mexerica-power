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

const { EntryDetail } = await import('./EntryDetail')
const api = (dom as unknown as { api: Record<string, unknown> }).api

/** A saved login and its one-time code state, as main answers them (MEP-804). */
function loginApi(state: () => unknown) {
  const totp: unknown[][] = []

  Object.assign(api, {
    vaultEntryOpen: async (id: string) => ({
      id,
      revision: 5,
      deviceIds: ['d1'],
      type: 'login',
      title: 'Conta',
      shown: { username: 'ana' },
      masked: ['password'],
    }),
    vaultTotpState: async (id: string) => {
      totp.push(['state', id])

      return state()
    },
    vaultTotpSetup: async (...args: unknown[]) => {
      totp.push(['setup', ...args])

      return { ok: true }
    },
    vaultTotpConfirm: async (...args: unknown[]) => {
      totp.push(['confirm', ...args])

      return { ok: true }
    },
    vaultTotpRemove: async (...args: unknown[]) => {
      totp.push(['remove', ...args])

      return { ok: true }
    },
  })

  return totp
}

const buttons = (root: { querySelectorAll: (s: string) => ArrayLike<unknown> }) =>
  Array.from(root.querySelectorAll('button')) as unknown as HTMLButtonElement[]
const named = (label: string) => buttons(document.body).find((b) => b.textContent === label)

async function click(button: HTMLButtonElement | undefined) {
  assert.ok(button)
  await act(async () => {
    button.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }) as never)
    await new Promise((r) => setTimeout(r, 20))
  })
}

const detail = () =>
  render(
    createElement(EntryDetail, { id: 'e9', revision: 5, onEdit: () => {}, onRemoved: () => {} }),
  )

test('a saved login without a code offers to set one up on this computer, for its revision', async () => {
  let state: unknown = { state: 'absent' }
  const totp = loginApi(() => state)
  const { host, root } = await detail()

  assert.ok(host.textContent?.includes('Not set up on this computer.'))
  assert.ok(
    host.textContent?.includes('Kept on this computer only. Other devices and Bots never get it.'),
  )
  state = { state: 'configured', origins: ['https://login.example.com'], revision: 5 }
  await click(named('Set up…'))
  expect(totp.filter(([c]) => c === 'setup')).toEqual([['setup', 'e9', 5]])
  // Asked again after the window closed: the new state shows.
  assert.ok(host.textContent?.includes('Set up on this computer for https://login.example.com.'))
  assert.ok(!host.textContent?.includes('otpauth'))
  await act(async () => root.unmount())
})

test('a code set up shows its sites and can be changed or removed after a confirmation', async () => {
  const totp = loginApi(() => ({
    state: 'configured',
    origins: ['https://login.example.com', 'https://example.com:8443'],
    revision: 5,
  }))
  const { host, root } = await detail()

  assert.ok(
    host.textContent?.includes(
      'Set up on this computer for https://login.example.com, https://example.com:8443.',
    ),
  )
  assert.ok(named('Change…'))
  await click(named('Remove'))
  expect(totp.filter(([c]) => c === 'remove')).toEqual([])
  const confirm = buttons(document.body)
    .filter((b) => b.textContent === 'Remove')
    .at(-1)

  await click(confirm)
  expect(totp.filter(([c]) => c === 'remove')).toEqual([['remove', 'e9']])
  await act(async () => root.unmount())
})

test('after the login changed, the code waits for the person to confirm it', async () => {
  const totp = loginApi(() => ({ state: 'needs_confirmation', origins: ['https://a.example.com'] }))
  const { host, root } = await detail()

  assert.ok(
    host.textContent?.includes(
      'This login changed. Confirm that the one-time code still belongs to it.',
    ),
  )
  assert.equal(named('Change…'), undefined)
  await click(named('Confirm'))
  expect(totp.filter(([c]) => c === 'confirm')).toEqual([['confirm', 'e9', 5]])
  await act(async () => root.unmount())
})

test('without a secure store there is nothing to set up; other types have no code at all', async () => {
  loginApi(() => ({ state: 'unavailable' }))
  const { host, root } = await detail()

  assert.ok(host.textContent?.includes('One-time codes cannot be kept on this computer.'))
  assert.equal(named('Set up…'), undefined)
  await act(async () => root.unmount())
  const totp = loginApi(() => ({ state: 'absent' }))

  api.vaultEntryOpen = async () => ({ ...editing, id: 'e9' })
  const site = await detail()

  assert.ok(!site.host.textContent?.includes('One-time code'))
  expect(totp).toEqual([])
  await act(async () => site.root.unmount())
})

test('the login form never asks for a one-time code: it is set up after saving', async () => {
  const { host, root } = await render(
    createElement(EntryForm, { type: 'login', onSaved: () => {}, onCancel: () => {} }),
  )

  assert.ok(!host.textContent?.includes('One-time code'))
  assert.ok(!host.textContent?.includes('otpauth'))
  await act(async () => root.unmount())
})

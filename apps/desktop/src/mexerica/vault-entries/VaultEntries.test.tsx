import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test } from 'bun:test'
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

const vault = (...ids: string[]) =>
  createElement(VaultEntries, {
    userId: 'u1',
    thisDeviceId: ids[0],
    devices: ids.map((id) => ({
      id,
      name: id,
      state: 'enrolled' as const,
      computer: false,
      fingerprint: id,
    })),
  })

/** Every root a test rendered, unmounted after it even when it fails. */
const mounted: { unmount: () => void }[] = []

afterEach(async () => {
  await act(async () => {
    for (const root of mounted.splice(0)) root.unmount()
  })
  document.body.innerHTML = ''
})

/** Waits until `check` holds for what is rendered now, or fails after `ms`. */
async function waitFor(check: () => boolean | undefined, what: string, ms = 3000) {
  const until = Date.now() + ms

  while (!check()) {
    if (Date.now() > until) assert.fail(`timed out waiting for ${what}`)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })
  }
}

async function render(node: React.ReactNode) {
  const host = document.createElement('div')

  document.body.append(host as never)
  const root = createRoot(host as never)

  mounted.push(root)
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
  const { root, client } = await render(vault('a', 'b'))

  expect(calls.filter(([c]) => c === 'rotate')).toHaveLength(1)
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, vault('a')))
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

  assert.ok(host.textContent?.includes('This name is shown to the Agent'))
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
const shows = (host: { textContent: string | null }, text: string) =>
  waitFor(() => host.textContent?.includes(text), `"${text}"`)

async function click(
  label: string,
  pick: (found: HTMLButtonElement[]) => HTMLButtonElement | undefined = (found) => found[0],
) {
  await waitFor(() => Boolean(named(label)), `the ${label} button`)
  const button = pick(buttons(document.body).filter((b) => b.textContent === label))

  assert.ok(button)
  await act(async () => {
    button.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }) as never)
  })
}

const detail = () =>
  render(
    createElement(EntryDetail, { id: 'e9', revision: 5, onEdit: () => {}, onRemoved: () => {} }),
  )

/** What the person reads before any save, in the Vault and in the setup window. */
const NOTICE = [
  'Your authenticator app is still needed: keep using it to get each code.',
  'The setup key is saved only on this computer, with no backup in the cloud. The app does not sync it or send it to Agents, but any program or terminal running under your account on this computer can read the credentials saved on it.',
  'In this version, neither the Vault nor Agents generate or enter the code.',
]

test('a saved login without a code says what to know, then sets one up for its revision', async () => {
  let state: unknown = { state: 'absent' }
  const totp = loginApi(() => state)
  const { host } = await detail()

  await shows(host, 'Not set up on this computer.')
  for (const line of NOTICE) assert.ok(host.textContent?.includes(line), line)
  state = { state: 'configured', origins: ['https://login.example.com'], revision: 5 }
  await click('Set up…')
  await waitFor(() => totp.some(([c]) => c === 'setup'), 'the setup call')
  expect(totp.filter(([c]) => c === 'setup')).toEqual([['setup', 'e9', 5]])
  // Asked again after the window closed: the new state shows.
  await shows(host, 'Set up on this computer for https://login.example.com.')
  assert.ok(!host.textContent?.includes('otpauth'))
})

test('a code set up shows its sites and can be changed or removed after a confirmation', async () => {
  const totp = loginApi(() => ({
    state: 'configured',
    origins: ['https://login.example.com', 'https://example.com:8443'],
    revision: 5,
  }))
  const { host } = await detail()

  await shows(
    host,
    'Set up on this computer for https://login.example.com, https://example.com:8443.',
  )
  for (const line of NOTICE) assert.ok(host.textContent?.includes(line), line)
  assert.ok(named('Change…'))
  await click('Remove')
  expect(totp.filter(([c]) => c === 'remove')).toEqual([])
  // The dialog's own button, after the one that opened it.
  await waitFor(
    () => buttons(document.body).filter((b) => b.textContent === 'Remove').length > 1,
    'the dialog',
  )
  await click('Remove', (found) => found.at(-1))
  await waitFor(() => totp.some(([c]) => c === 'remove'), 'the remove call')
  expect(totp.filter(([c]) => c === 'remove')).toEqual([['remove', 'e9']])
})

test('after the login changed, the code waits for the person to confirm it', async () => {
  const totp = loginApi(() => ({ state: 'needs_confirmation', origins: ['https://a.example.com'] }))
  const { host } = await detail()

  await shows(host, 'This login changed. Confirm that the one-time code still belongs to it.')
  assert.equal(named('Change…'), undefined)
  await click('Confirm')
  await waitFor(() => totp.some(([c]) => c === 'confirm'), 'the confirm call')
  expect(totp.filter(([c]) => c === 'confirm')).toEqual([['confirm', 'e9', 5]])
})

test('where codes cannot be kept there is nothing to set up; other types have no code at all', async () => {
  const unavailable = loginApi(() => ({ state: 'unavailable' }))
  const { host } = await detail()

  await shows(host, 'One-time codes cannot be kept on this computer.')
  assert.ok(
    host.textContent?.includes(
      'This is off for now. It will only work in the installed app on Windows 10 (version 2004) or later.',
    ),
  )
  assert.equal(named('Set up…'), undefined)
  expect(unavailable).toEqual([['state', 'e9']])
  const totp = loginApi(() => ({ state: 'absent' }))

  api.vaultEntryOpen = async () => ({ ...editing, id: 'e9' })
  const site = await detail()

  await shows(site.host, 'Banco X')
  assert.ok(!site.host.textContent?.includes('One-time code'))
  expect(totp).toEqual([])
})

test('the login form never asks for a one-time code: it is set up after saving', async () => {
  const { host } = await render(
    createElement(EntryForm, { type: 'login', onSaved: () => {}, onCancel: () => {} }),
  )

  await waitFor(() => Boolean(host.querySelector('form')), 'the form')
  assert.ok(!host.textContent?.includes('One-time code'))
  assert.ok(!host.textContent?.includes('otpauth'))
})

test('a declined confirmation shows no value and no toast; a real error still does', async () => {
  const { toast } = await import('../../components/ui/toast')
  const shown: unknown[][] = []
  const original = toast.apiError

  toast.apiError = ((...args: unknown[]) => void shown.push(args)) as never
  let fail: Error = new Error('mexerica-vault-confirm-declined')

  loginApi(() => ({ state: 'absent' }))
  Object.assign(api, {
    vaultEntryReveal: async () => {
      throw fail
    },
  })
  try {
    const { host } = await detail()

    await shows(host, 'ana')
    await click('Show')
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.ok(host.textContent?.includes('••••••••'))
    assert.deepEqual(shown, [])
    assert.ok(named('Show'))
    fail = new Error('network down')
    await click('Show')
    await waitFor(() => shown.length === 1, 'the error toast')
  } finally {
    toast.apiError = original
  }
})

test('editing another entry while a form is open shows and saves that entry', async () => {
  calls.length = 0
  const views: EntryView[] = [
    editing,
    {
      ...editing,
      id: 'e2',
      revision: 7,
      title: 'Loja Y',
      alias: 'Loja Y',
      shown: { site: 'https://loja.example', login: 'ana' },
    },
  ]

  Object.assign(api, {
    vaultEntriesList: async () =>
      views.map(({ id, revision, type, title }) => ({ id, revision, shown: { type, title } })),
    vaultEntryOpen: async (id: string) => views.find((view) => view.id === id),
  })
  const { host } = await render(vault('d1'))
  const inputs = () =>
    Array.from(host.querySelectorAll('form input')) as unknown as HTMLInputElement[]

  for (const { title } of views) {
    await waitFor(() => host.textContent?.includes(title), title)
    await act(async () => {
      buttons(host)
        .find((b) => b.hasAttribute('aria-expanded') && b.textContent?.includes(title))
        ?.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }) as never)
    })
    await click('Edit')
    await waitFor(() => host.textContent?.includes(`Edit ${title}`), `the ${title} form`)
  }
  assert.ok(inputs().some((input) => input.value === 'https://loja.example'))
  await act(async () => {
    host
      .querySelector('form')
      ?.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }) as never)
    await new Promise((r) => setTimeout(r, 20))
  })
  const [, form, at] = calls.find(([c]) => c === 'save')!

  expect(form).toEqual({
    type: 'site',
    title: 'Loja Y',
    alias: 'Loja Y',
    fields: { site: 'https://loja.example', login: 'ana', password: null },
  })
  expect(at).toEqual({ id: 'e2', revision: 7, deviceIds: ['d1'] })
})

const summary = (id: string, type: string, title: string) => ({
  id,
  revision: 1,
  updatedAt: '2026-12-01T00:00:00Z',
  deviceIds: ['d1'],
  rekey: false,
  shown: { type, title },
})
const headings = (host: HTMLElement) =>
  Array.from(host.querySelectorAll('h2')).map((h) => h.textContent)

test('one list groups entries and named keys by kind, and a kind filters it', async () => {
  Object.assign(api, {
    vaultEntriesList: async () => [
      summary('n', 'note', 'Alarm'),
      summary('s', 'site', 'Bank'),
      summary('l', 'login', 'Router'),
      { ...summary('x', 'note', ''), shown: null },
    ],
    vaultItems: async () => [
      { name: 'github-token', updatedAt: '2026-12-01T00:00:00Z', deviceIds: ['d1'] },
    ],
  })
  const { host } = await render(vault('d1'))

  await shows(host, 'github-token')
  expect(headings(host)).toEqual([
    'Passwords',
    'Access keys',
    'Notes',
    'Not available on this device',
  ])
  await click('Access keys1')
  expect(headings(host)).toEqual(['Access keys'])
  assert.ok(!host.textContent?.includes('Router'))
  await click('All5')
  assert.ok(host.textContent?.includes('Router'))
})

test('a server without typed entries still lists named keys and adds one', async () => {
  Object.assign(api, {
    vaultEntriesAvailable: async () => false,
    vaultItems: async () => [
      { name: 'stripe', updatedAt: '2026-12-01T00:00:00Z', deviceIds: ['d1'] },
    ],
  })
  try {
    const { host } = await render(vault('d1'))

    await shows(host, 'stripe')
    await click('Add')
    await waitFor(() => Boolean(host.querySelector('textarea[aria-label="Value"]')), 'the form')
  } finally {
    api.vaultEntriesAvailable = async () => true
  }
})

test('adding asks for the kind first; a password is for a website or an app', async () => {
  const { host } = await render(vault('d1'))

  await click('Add')
  await waitFor(() => document.body.textContent?.includes('What do you want to save?'), 'the kinds')
  // Documents need a server that keeps their files; this one does not.
  assert.ok(!document.body.textContent?.includes('A PDF or photo'))
  await act(async () => {
    buttons(document.body)
      .find((b) => b.textContent?.includes('For a website'))
      ?.click()
  })
  await shows(host, 'New Website login')
  await click('App or device')
  await shows(host, 'New Username and password')
})

import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const P = '11111111-1111-1111-1111-111111111111'
const A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const C = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
const D = 'dddddddd-dddd-dddd-dddd-dddddddddddd'
const V = 'a'.repeat(64)
const sent: unknown[] = []
const placed: unknown[] = []
const stored: unknown[] = []

type Item = { id: string; name: string; on: boolean; added?: boolean }
type Answer = {
  before: boolean
  opened?: boolean
  items: Item[]
  audience?: { team: boolean; version: string; people: string[] }
  shared?: object[]
}
let vault: Answer
let refuse: string[] = []

Object.assign(dom, {
  api: {
    vaultStatus: () =>
      Promise.resolve({
        thisDeviceId: 'mac',
        devices: [{ id: 'mac', name: 'Mac', state: 'enrolled', computer: false, fingerprint: 'f' }],
      }),
    vaultItems: () =>
      Promise.resolve(
        vault.items.map(({ name }) => ({ name, updatedAt: '2027', deviceIds: ['mac'] })),
      ),
    vaultSet: (name: string, value: string, devices: string[], seen: string | null) => {
      if (refuse.includes(name)) return Promise.reject(new Error('Refused'))
      stored.push([name, value, devices, seen])
      vault.items.push({ id: name === 'NOVA' ? C : D, name, on: false })

      return Promise.resolve()
    },
    mexericaProjects: (
      _team: string,
      op: { kind: string; items?: string[]; item?: string; to?: string; on?: boolean },
    ) => {
      if (op.kind === 'placeVaultKey') {
        const {
          kind: _kind,
          projectId: _projectId,
          ...change
        } = op as never as {
          kind: string
          projectId: string
        }

        placed.push(change)
      }
      if (op.kind === 'chooseVault') {
        sent.push(op.items)
        vault = {
          before: false,
          items: vault.items.map((item) => ({ ...item, on: op.items!.includes(item.id) })),
        }
      }

      return Promise.resolve({ ok: true, value: vault })
    },
  },
})

mock.module('../../../components/ui/select', () => ({
  AppSelect: ({
    options,
    onValueChange,
  }: {
    options: { value: string; label: string }[]
    onValueChange: (value: string) => void
  }) =>
    options.map(({ value, label }) =>
      createElement(
        'button',
        { key: value, type: 'button', onClick: () => onValueChange(value) },
        label,
      ),
    ),
}))

const { QueryClientProvider } = await import('@tanstack/react-query')
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { VaultPanel } = await import('./VaultPanel')

async function open(answer: Answer) {
  sent.length = 0
  placed.length = 0
  stored.length = 0
  vault = answer
  queryClient.clear()
  const host = document.createElement('div')

  document.body.replaceChildren(host)
  const root = createRoot(host)
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

  await act(async () =>
    root.render(
      createElement(
        CurrentUserContext.Provider,
        { value: { id: 'ana', name: 'Ana' } as never },
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(VaultPanel, { teamId: 'team', projectId: P }),
        ),
      ),
    ),
  )
  await settle()

  return {
    text: () => host.textContent,
    on: () =>
      [...host.querySelectorAll('[role=switch]')].map((item) => item.getAttribute('aria-checked')),
    /** Dialogs open outside the page. */
    all: () => document.body.textContent,
    type: async (label: string, value: string) => {
      const field = host.querySelector<HTMLTextAreaElement>(`[aria-label="${label}"]`)

      assert.ok(field, label)
      const proto = Object.getPrototypeOf(field) as object

      await act(async () => {
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, value)
        field.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
      })
      await settle()
    },
    press: async (name: string) => {
      const button = [...document.body.querySelectorAll('button')].find(
        (item) => item.textContent === name || item.getAttribute('aria-label') === name,
      )

      assert.ok(button, name)
      await act(async () => button.click())
      await settle()
    },
    close: () => act(async () => root.unmount()),
  }
}

const items = (on: boolean) => [
  { id: A, name: 'LOJA', on },
  { id: B, name: 'BANCO', on },
]

test('each key is turned on by itself, and the last one off leaves none', async () => {
  const view = await open({ before: false, items: items(false) })

  assert.deepEqual(view.on(), ['false', 'false'])
  assert.match(view.text(), /Only you use them/)
  await view.press('Let this project use LOJA')
  assert.deepEqual(view.on(), ['true', 'false'])
  await view.press('Let this project use LOJA')
  assert.deepEqual(sent, [[A], []])
  await view.close()
})

test('before a choice it says others may use them too, and never that only the person does', async () => {
  const view = await open({ before: true, items: items(true) })

  assert.match(view.text(), /Other people in the project can use them too/)
  assert.doesNotMatch(view.text(), /Only you use them/)
  await view.press('Keep them all, only for me')
  assert.deepEqual(sent, [[A, B]])
  assert.match(view.text(), /Only you use them/)
  await view.close()
})

test('a project that others came to see says why the keys stopped', async () => {
  const view = await open({ before: false, opened: true, items: items(false) })

  assert.match(view.text(), /stopped using your keys/)
  await view.close()
})

const shared = (people = ['Ana', 'Bruno']) => ({
  before: false,
  items: [
    { id: A, name: 'LOJA', on: false },
    { id: B, name: 'BANCO', on: true, added: true },
  ],
  audience: { team: false, version: V, people },
  shared: [
    { id: A, name: 'LOJA', on: true, mine: true, ownerName: 'Ana', waiting: ['Carla'] },
    { id: C, name: 'DELE', on: true, mine: false, ownerName: 'Bruno', waiting: [] },
  ],
})

test('sharing says who gets to use it first, and only a yes sends it', async () => {
  const view = await open(shared())

  assert.match(view.text(), /Cannot use it yet: Carla/)
  assert.match(view.text(), /Shared by Bruno/)
  // Hers to switch: the shared one and her own. His is not.
  assert.deepEqual(view.on(), ['true', 'true'])
  await view.press('Allow')
  assert.match(view.all(), /Who can use it: Ana and Bruno\./)
  await view.press('Cancel')
  assert.deepEqual(placed, [])
  await view.press('Allow')
  await view.press('Share')
  assert.deepEqual(placed, [{ item: A, to: 'shared', on: true, audience: V }])
  await view.close()
})

test('a new key shared at once closes the form, and the next one is again only for the person', async () => {
  const view = await open(shared())

  await view.press('Add key')
  await view.press('Everyone who sees the project')
  await view.type('Name', 'NOVA')
  await view.type('Value', 'um')
  await view.press('Save')
  await view.press('Share')
  assert.deepEqual(placed, [{ item: C, to: 'shared', on: true, audience: V }])
  assert.doesNotMatch(view.text(), /Who can use it/)
  await view.press('Add key')
  await view.type('Name', 'OUTRA')
  await view.type('Value', 'dois')
  await view.press('Save')
  assert.deepEqual(placed[1], { item: D, to: 'own', on: true })
  await view.close()
})

test('taking one out says it stays in the Vault; turning it off does not ask', async () => {
  const view = await open(shared())

  await view.press('Let this project use LOJA')
  assert.deepEqual(placed, [{ item: A, to: 'shared', on: false }])
  await view.press('Take BANCO out of the project')
  assert.match(view.all(), /It stays in your Vault/)
  await view.press('Remove')
  assert.deepEqual(placed[1], { item: B, to: 'none', on: false })
  await view.close()
})

test('several pasted: a name the Vault has is never written, and one refused is named', async () => {
  const view = await open(shared())

  refuse = ['RUIM']
  await view.press('Paste several')
  await view.type('Keys, one per line', 'LOJA=outro\nNOVA=um\nRUIM=dois\nsolta')
  assert.match(view.text(), /To add: NOVA, RUIM/)
  assert.match(view.text(), /not changed: LOJA/)
  assert.match(view.text(), /NAME=value: 4/)
  await view.press('Save')
  assert.deepEqual(stored, [['NOVA', 'um', ['mac'], null]])
  assert.deepEqual(placed, [{ item: C, to: 'own', on: true }])
  assert.match(view.text(), /RUIM was not saved/)
  refuse = []
  await view.close()
})

test('a new key with a name the Vault has cannot be saved over it', async () => {
  const view = await open(shared())

  await view.press('Add key')
  await view.type('Name', 'LOJA')
  await view.type('Value', 'outro')
  assert.match(view.text(), /already has this name/)
  await view.press('Save')
  assert.deepEqual(stored, [])
  await view.type('Name', 'OUTRA')
  await view.press('Save')
  assert.deepEqual(stored, [['OUTRA', 'outro', ['mac'], null]])
  assert.deepEqual(placed, [{ item: D, to: 'own', on: true }])
  await view.close()
})

test('a server from before sharing shows every key with its switch, and nothing it cannot do', async () => {
  const view = await open({ before: false, items: items(false) })

  assert.doesNotMatch(view.text(), /Add key|Paste several|Shared/)
  await view.press('Let this project use LOJA')
  assert.deepEqual([sent, placed], [[[A]], []])
  await view.close()
})

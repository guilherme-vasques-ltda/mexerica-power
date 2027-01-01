import assert from 'node:assert/strict'

import { test } from 'bun:test'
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
const sent: unknown[] = []
let vault: { before: boolean; opened?: boolean; items: { id: string; name: string; on: boolean }[] }

Object.assign(dom, {
  api: {
    mexericaProjects: (_team: string, op: { kind: string; items?: string[] }) => {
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

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { VaultPanel } = await import('./VaultPanel')

async function open(answer: typeof vault) {
  sent.length = 0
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
        createElement(VaultPanel, { teamId: 'team', projectId: P }),
      ),
    ),
  )
  await settle()

  return {
    text: () => host.textContent,
    on: () =>
      [...host.querySelectorAll('[role=switch]')].map((item) => item.getAttribute('aria-checked')),
    press: async (name: string) => {
      const button = [...host.querySelectorAll('button')].find(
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

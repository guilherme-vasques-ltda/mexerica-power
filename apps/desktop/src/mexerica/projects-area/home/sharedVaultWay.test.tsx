import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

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
const project = {
  id: P,
  name: 'Aurora',
  folder: 'Mexerica/x',
  repos: [],
  instructions: '',
  rules: [],
  visibility: 'members',
  memberIds: ['bruno'],
  createdBy: 'ana',
  canEdit: true,
  revision: 1,
}
let keeps = true
const values: Record<string, () => unknown> = {
  capabilities: () => ({
    projects: 1,
    projectsArea: 1,
    projectBot: 1,
    ...(keeps && { projectVault: 1 }),
  }),
  list: () => ({ projects: [project] }),
  area: () => ({ groups: [], placements: [] }),
  vault: () => ({ before: true, items: [] }),
}
const api: Record<string, unknown> = {
  mexericaProjects: (_team: string, { kind }: { kind: string }) =>
    Promise.resolve({ ok: true, value: values[kind]?.() }),
}

Object.assign(dom, {
  api: new Proxy(api, {
    get: (target, name) => target[String(name)] ?? (() => Promise.resolve(null)),
  }),
})
mock.module('../../../components/ui/select', () => ({ AppSelect: () => null }))
mock.module('./VaultPanel', () => ({
  VaultPanel: ({ projectId }: { projectId: string }) =>
    createElement('div', { 'data-vault': projectId }),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { ProjectsPage } = await import('../ProjectsPage')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 500)))
const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
  )
let at = ''

async function open(filter: string, run: () => Promise<void>) {
  const host = document.createElement('div')
  const root = createRoot(host)

  function Screen() {
    const [now, setNow] = useState(filter)

    at = now

    return createElement(ProjectsPage, {
      teamId: 'team',
      filter: now,
      onFilterChange: setNow,
      onOpenConversation: () => undefined,
      onOpenAgentChat: () => undefined,
    })
  }

  queryClient.clear()
  document.body.replaceChildren(host)
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          CurrentUserContext.Provider,
          { value: { id: 'ana', name: 'Ana' } as never },
          createElement(Screen),
        ),
      ),
    ),
  )
  await settle()
  await run()
  await act(async () => root.unmount())
}

test('a project other people see opens its Vault from its page, and back returns there', () =>
  open(P, async () => {
    await act(async () => button('Vault')!.click())
    await settle()
    assert.equal(at, `${P}/vault`)
    assert.ok(document.querySelector(`[data-vault="${P}"]`))
    await act(async () => button('Back')!.click())
    await settle()
    assert.equal(at, P)
    assert.ok(button('Vault'))
  }))

test('a server without the Vault page shows no way to it', async () => {
  keeps = false
  await open(`${P}/vault`, () => {
    assert.equal(button('Vault'), undefined)
    assert.equal(document.querySelector('[data-vault]'), null)

    return Promise.resolve()
  })
})

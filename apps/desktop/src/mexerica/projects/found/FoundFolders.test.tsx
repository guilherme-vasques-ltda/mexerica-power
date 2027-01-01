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
const ops: { kind: string; path?: string; fullName?: string }[] = []
let found: unknown
const computer = { device: 'd', label: 'Mesa', folder: 'default', path: '/casa', repos: [] }

Object.assign(dom, {
  api: {
    mexericaProjects: (_team: string, op: (typeof ops)[number]) => {
      ops.push(op)
      const value = {
        capabilities: { projects: 1, projectFolders: 1 },
        findFolders: found,
        useFound: true,
        declineFound: true,
        unlinkRepo: computer,
      }[op.kind]

      return Promise.resolve({ ok: true, value: value ?? null })
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { FoundLines, FoundQuestion } = await import('./FoundFolders')
const { useFoundFolders } = await import('./useFoundFolders')

const project = (over: object = {}) =>
  ({
    id: P,
    name: 'Aurora',
    folder: 'Mexerica/aurora',
    repos: [{ fullName: 'aurora/notas', branch: 'main' }],
    instructions: '',
    visibility: 'private',
    memberIds: [],
    createdBy: 'ana',
    canEdit: true,
    revision: 1,
    ...over,
  }) as never

function Found({ of }: { of: never }) {
  const control = useFoundFolders('team', of)

  return createElement(
    'div',
    null,
    createElement(FoundLines, control),
    createElement(FoundQuestion, control),
  )
}

async function open(answer: unknown, of = project()) {
  ops.length = 0
  found = answer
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
        createElement(Found, { of }),
      ),
    ),
  )
  await settle()

  return {
    text: () => host.textContent,
    click: async (name: string) => {
      const button = [...host.querySelectorAll('button')].find((item) => item.textContent === name)

      assert.ok(button, name)
      await act(async () => button.click())
      await settle()
    },
    kinds: () => ops.map((op) => op.kind),
    close: () => act(async () => root.unmount()),
  }
}

test('says what was linked and where else it is used, and Undo takes it back', async () => {
  const view = await open({
    linked: [{ fullName: 'aurora/notas', path: '/casa/notas', also: 'Feira' }],
    choices: [],
  })

  assert.match(view.text(), /found the notas folder.*The project Feira uses it too\..*Undo/u)
  await view.click('Undo')
  assert.ok(view.kinds().includes('unlinkRepo'))
  assert.match(view.text(), /notas folder unlinked.*still on this computer/u)
  assert.doesNotMatch(view.text(), /Undo/u)
  await view.close()
})

test('asks which of two, and says it once chosen', async () => {
  const view = await open({
    linked: [],
    choices: [{ fullName: 'aurora/notas', folders: ['/casa/um', '/casa/dois'] }],
  })

  assert.match(view.text(), /Which folder should notas use\?/u)
  await view.click('/casa/dois')
  assert.equal(ops.find((op) => op.kind === 'useFound')?.path, '/casa/dois')
  assert.match(view.text(), /found the notas folder/u)
  assert.doesNotMatch(view.text(), /Which folder/u)
  await view.close()
})

test('none of them closes the question for good', async () => {
  const view = await open({
    linked: [],
    choices: [{ fullName: 'aurora/notas', folders: ['/casa/um', '/casa/dois'] }],
  })

  await view.click('None of these')
  assert.ok(view.kinds().includes('declineFound'))
  assert.equal(view.text(), '')
  await view.close()
})

test('does not look in a project others see, or with Git from the app off', async () => {
  for (const of of [project({ visibility: 'team' }), project({ createdBy: 'bia' })]) {
    const view = await open({ linked: [], choices: [] }, of)

    assert.ok(!view.kinds().includes('findFolders'))
    await view.close()
  }
  localStorage.setItem('mexerica.projectClone', '0')
  const view = await open({ linked: [], choices: [] })

  assert.ok(!view.kinds().includes('findFolders'))
  await view.close()
  localStorage.removeItem('mexerica.projectClone')
})

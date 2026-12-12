import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { HomeOperation, HomeResponse } from './contract'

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

let user: { id: string } | null = { id: 'u1' }

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => user }))
mock.module('../../components/ui/toast', () => ({ toast: { error: () => {} } }))

const asked: { teamId: string; op: HomeOperation }[] = []
let answer: (op: HomeOperation) => HomeResponse

Object.assign(dom, {
  api: {
    mexericaHome: (teamId: string, op: HomeOperation) => {
      asked.push({ teamId, op })

      return Promise.resolve(answer(op))
    },
  },
})

const { useBotSections } = await import('./useBotSections')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40))
  })

beforeEach(() => {
  asked.length = 0
  user = { id: 'u1' }
  queryClient.clear()
})

type Seen = ReturnType<typeof useBotSections>

async function mount(teamId = 't1') {
  const seen: { current?: Seen } = {}
  const Probe = () => {
    seen.current = useBotSections(teamId)

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(() => root.render(createElement(Probe)))
  await settle()

  return { seen, unmount: () => act(() => root.unmount()) }
}

const server = (revision: number) => ({
  sections: [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: ['a'] }],
  revision,
  updatedAt: null,
})

test('an old server: no Sessions, and nothing is read from it but the announcement', async () => {
  answer = () => ({ ok: false, status: 404, message: 'Not found' })
  const view = await mount()

  assert.equal(view.seen.current?.ready, false)
  assert.deepEqual(
    asked.map((entry) => entry.op.kind),
    ['capabilities'],
  )
  await view.unmount()
})

test('a server that does not announce botSections shows no Sessions', async () => {
  answer = (op) =>
    op.kind === 'capabilities'
      ? { ok: true, value: { automationCalendar: 1 } }
      : { ok: true, value: server(1) }
  const view = await mount()

  assert.equal(view.seen.current?.ready, false)
  assert.equal(
    asked.some((entry) => entry.op.kind === 'sections'),
    false,
  )
  await view.unmount()
})

test('an announcing server gives the person’s Sessions', async () => {
  answer = (op) =>
    op.kind === 'capabilities'
      ? { ok: true, value: { botSections: 1 } }
      : { ok: true, value: server(2) }
  const view = await mount()

  assert.equal(view.seen.current?.ready, true)
  assert.equal(view.seen.current?.sections[0].name, 'Loja')
  await view.unmount()
})

test('signed out, nothing is asked', async () => {
  user = null
  answer = () => ({ ok: true, value: { botSections: 1 } })
  const view = await mount()

  assert.equal(view.seen.current?.ready, false)
  assert.deepEqual(asked, [])
  await view.unmount()
})

test('a change is saved on the server’s revision and shows', async () => {
  answer = (op) => {
    if (op.kind === 'capabilities') return { ok: true, value: { botSections: 1 } }
    if (op.kind === 'saveSections')
      return {
        ok: true,
        value: { sections: op.sections, revision: op.expectedRevision + 1, updatedAt: null },
      }

    return { ok: true, value: server(5) }
  }
  const view = await mount()

  await act(async () => {
    void view.seen.current?.edit({ kind: 'move', sessionId: 'a', sectionId: null })
  })
  await settle()
  assert.deepEqual(view.seen.current?.sections[0].sessionIds, [])
  const saved = asked.find((entry) => entry.op.kind === 'saveSections')?.op

  assert.deepEqual(saved, {
    kind: 'saveSections',
    expectedRevision: 5,
    sections: [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: [] }],
  })
  await view.unmount()
})

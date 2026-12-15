import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { HomeOperation, HomeResponse } from './contract'
import type { BotSectionsSnapshot } from './sections'
import type { ContextMenuItem } from '../../components/ContextMenu'
import type { Item } from '../../components/sidebar/types'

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

mock.module('../../components/ui/toast', () => ({ toast: { error: () => {} } }))

const saved: HomeOperation[] = []
let refuse = false

Object.assign(dom, {
  api: {
    mexericaHome: (_teamId: string, op: HomeOperation): Promise<HomeResponse> => {
      saved.push(op)
      if (refuse && op.kind === 'saveSections') return Promise.reject(new Error('offline'))

      return Promise.resolve({
        ok: true,
        value:
          op.kind === 'saveSections'
            ? { sections: op.sections, revision: op.expectedRevision + 1, updatedAt: null }
            : {},
      })
    },
  },
})

const { moveToItems } = await import('./moveToItems')
const { homeKeys } = await import('./queries')
const { sectionsSync } = await import('./useBotSections')
const { useSessionDialog } = await import('./sessionDialogs')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')

const bot: Item = { key: 'agent-session:a', label: 'Ana', enabled: true, bot: true }
const snapshot: BotSectionsSnapshot = {
  sections: [
    { id: 's1', name: 'Loja', collapsed: false, sessionIds: ['a'] },
    { id: 's2', name: 'Clientes', collapsed: false, sessionIds: [] },
  ],
  revision: 3,
  updatedAt: null,
}

function serverHas(sessions: boolean) {
  queryClient.clear()
  if (!sessions) return
  queryClient.setQueryData(homeKeys.capabilities('t1', 'u1'), true)
  queryClient.setQueryData(homeKeys.sections('t1', 'u1'), snapshot)
  sectionsSync('t1', 'u1').receive(snapshot)
}

beforeEach(() => {
  saved.length = 0
  serverHas(true)
})

const labels = (list: ContextMenuItem[]) =>
  list.map((entry) => ('label' in entry ? entry.label : 'separator' in entry ? '-' : ''))

test('a Bot’s menu lists each Session, No session and a new Session, and marks where it is', () => {
  const list = moveToItems('t1', 'u1', bot)

  assert.deepEqual(labels(list), ['Move to', 'Loja', 'Clientes', 'No session', 'New Session…', '-'])
  assert.deepEqual(
    list.map((entry) => ('hint' in entry && entry.hint ? 'here' : '')),
    ['', 'here', '', '', '', ''],
  )
})

test('choosing a Session or No session moves the Bot there, on the server’s revision', async () => {
  const list = moveToItems('t1', 'u1', bot)
  const pick = (key: string) =>
    (list.find((entry) => entry.key === key) as { onSelect: () => void }).onSelect()

  pick('move-to:s2')
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  const [first] = saved

  assert.equal(first.kind, 'saveSections')
  assert.deepEqual(
    first.kind === 'saveSections' && [
      first.expectedRevision,
      first.sections.map((e) => e.sessionIds),
    ],
    [3, [[], ['a']]],
  )
})

test('New Session… opens the dialog with this Bot to go in it', async () => {
  let dialog: unknown
  const Watch = () => {
    dialog = useSessionDialog()

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(() => root.render(createElement(Watch)))
  const list = moveToItems('t1', 'u1', bot)

  await act(async () =>
    (list.find((entry) => entry.key === 'move-to:new') as { onSelect: () => void }).onSelect(),
  )
  assert.deepEqual(dialog, { kind: 'create', teamId: 't1', withSessionId: 'a' })
  await act(() => root.unmount())
})

test('nothing for Sessions that are off, or for a row that is no Bot of its own', () => {
  serverHas(false)
  assert.deepEqual(moveToItems('t1', 'u1', bot), [])
  serverHas(true)
  assert.deepEqual(moveToItems('t1', 'u1', { ...bot, task: true, botNested: true }), [])
  assert.deepEqual(moveToItems('t1', 'u1', { ...bot, key: 'team.agent' }), [])
  assert.deepEqual(moveToItems('t1', 'other', bot), [])
})

const spoken = () =>
  [...dom.document.querySelectorAll('[aria-live]')].map((node) => node.textContent).join('|')

test('a move a screen reader cannot see is said once when it is saved', async () => {
  refuse = false
  const list = moveToItems('t1', 'u1', bot)

  await act(async () => {
    ;(list.find((entry) => entry.key === 'move-to:s2') as { onSelect: () => void }).onSelect()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  assert.equal(spoken(), 'Ana moved to Clientes')
})

test('a move that could not be saved is not said as done (the error toast says it)', async () => {
  refuse = true
  for (const node of dom.document.querySelectorAll('[aria-live]')) node.textContent = ''
  const list = moveToItems('t1', 'u1', bot)

  await act(async () => {
    ;(list.find((entry) => entry.key === 'move-to:none') as { onSelect: () => void }).onSelect()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  refuse = false
  assert.doesNotMatch(spoken(), /moved/)
})

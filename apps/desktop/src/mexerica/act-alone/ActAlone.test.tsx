import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ActedLineItem } from './acted'
import type { BergaOperation, BergaResponse } from '../berga/contract'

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

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'u1' }) }))

let sent: BergaOperation[] = []
let answers: Partial<Record<BergaOperation['kind'], BergaResponse>> = {}
const ok = (value: unknown): BergaResponse => ({ ok: true, value })
const refused = (status: number): BergaResponse => ({ ok: false, status, message: 'no' })

Object.assign(dom, {
  api: {
    mexericaBerga: (_team: string, op: BergaOperation): Promise<BergaResponse> => {
      sent.push(op)

      return Promise.resolve(answers[op.kind] ?? ok({}))
    },
  },
})

const { ActedLine } = await import('./ActedLine')
const { AlonePanel } = await import('./AlonePanel')
const { CreatedItemLine } = await import('../chat/CreatedItemLine')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')

const id = '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c10'
const item: ActedLineItem = {
  id,
  teamId: 't1',
  kind: 'rename',
  title: 'June budget',
  change: { field: 'title', from: 'Budget', to: 'June budget' },
}

beforeEach(() => {
  queryClient.clear()
  sent = []
  answers = {
    capabilities: ok({ berga: 1, actAlone: 1 }),
    alone: ok({ off: false, ask: [] }),
    action: ok({ state: 'done' }),
  }
  dom.document.body.innerHTML = ''
})

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

async function render(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(element))
  await settle()
  const nodes = () => [...dom.document.querySelectorAll('button')] as unknown as HTMLButtonElement[]
  const find = (name: string) =>
    nodes().find((node) => (node.getAttribute('aria-label') ?? node.textContent?.trim()) === name)

  return {
    text: () => dom.document.body.textContent ?? '',
    find,
    press: async (name: string) => {
      const node = find(name)

      assert.ok(node, `a "${name}" button`)
      await act(async () => node.click())
      await settle()
    },
    unmount: () => act(() => root.unmount()),
  }
}

test('undo says it is undone, offers to ask first and is remembered after a reload', async () => {
  let view = await render(createElement(ActedLine, { item }))

  assert.match(view.text(), /Conversation renamed: Budget → June budget/u)
  answers.undoAction = ok({ state: 'undone' })
  await view.press('Undo')
  assert.deepEqual(sent.at(-1), { kind: 'undoAction', id })
  assert.match(view.text(), /Undone/u)
  assert.equal(view.find('Undo'), undefined)
  answers.setAlone = ok({ off: false, ask: ['rename'] })
  await view.press('Always ask first')
  assert.deepEqual(sent.at(-1), { kind: 'setAlone', change: { kind: 'rename', ask: true } })
  assert.match(view.text(), /You will be asked first/u)
  await view.unmount()

  queryClient.clear()
  answers.action = ok({ state: 'undone' })
  view = await render(createElement(ActedLine, { item }))
  assert.match(view.text(), /Undone/u)
  assert.equal(view.find('Undo'), undefined)
  assert.equal(view.find('Always ask first'), undefined)
  await view.unmount()
})

test('later work is kept and said so; a failure can be tried again', async () => {
  const view = await render(createElement(ActedLine, { item }))

  answers.undoAction = refused(503)
  await view.press('Undo')
  assert.match(view.text(), /Could not undo/u)
  answers.undoAction = refused(409)
  await view.press('Undo')
  assert.match(view.text(), /It changed after that, so nothing was undone/u)
  assert.doesNotMatch(view.text(), /Undone/u)
  await view.unmount()
})

test('an action the server no longer keeps offers no undo', async () => {
  answers.action = refused(404)
  const view = await render(createElement(ActedLine, { item }))

  assert.match(view.text(), /Conversation renamed/u)
  assert.equal(view.find('Undo'), undefined)
  await view.unmount()
})

const panel = () => createElement(AlonePanel, { teamId: 't1', userId: 'u1' })

test('one switch turns it all off, and each kind can ask first', async () => {
  const view = await render(panel())

  answers.setAlone = ok({ off: false, ask: ['note'] })
  await view.press('Always ask first: Notes')
  assert.deepEqual(sent.at(-1), { kind: 'setAlone', change: { kind: 'note', ask: true } })
  assert.equal(view.find('Always ask first: Notes')?.getAttribute('aria-checked'), 'true')
  answers.setAlone = ok({ off: true, ask: ['note'] })
  await view.press('Act without asking when it can be undone')
  assert.deepEqual(sent.at(-1), { kind: 'setAlone', change: { off: true } })
  assert.match(view.text(), /Off: Berga and your Agents ask/u)
  assert.equal(view.find('Always ask first: Notes'), undefined)
  await view.unmount()
})

test('an older server shows nothing and is asked nothing', async () => {
  answers.capabilities = ok({ berga: 1, history: 1 })
  const view = await render(panel())

  assert.equal(view.text(), '')
  assert.deepEqual(
    sent.map(({ kind }) => kind),
    ['capabilities'],
  )
  await view.unmount()
})

test('choices that did not load are said so, never shown as on', async () => {
  answers.alone = refused(503)
  const view = await render(panel())

  assert.match(view.text(), /Could not load your choices/u)
  assert.equal(view.find('Act without asking when it can be undone'), undefined)
  await view.unmount()
})

test('My tasks has its switch only where the server knows it', async () => {
  let view = await render(panel())

  assert.equal(view.find('Always ask first: My tasks'), undefined)
  assert.ok(view.find('Always ask first: Notes'))
  await view.unmount()

  queryClient.clear()
  const kinds = ['note', 'person', 'bot_face', 'rename', 'task']

  answers.alone = ok({ off: false, ask: [], kinds })
  answers.setAlone = ok({ off: false, ask: ['task'], kinds })
  view = await render(panel())
  await view.press('Always ask first: My tasks')
  assert.deepEqual(sent.at(-1), { kind: 'setAlone', change: { kind: 'task', ask: true } })
  assert.equal(view.find('Always ask first: My tasks')?.getAttribute('aria-checked'), 'true')
  await view.unmount()
})

test('an edited task says what changed in words and can be undone', async () => {
  const edited = {
    area: 'tasks' as const,
    title: 'Rent',
    updated: true,
    acted: { id, teamId: 't1' },
    changes: [
      { field: 'priority', from: 'none', to: 'high' },
      { field: 'due', from: '', to: '2026-12-28 09:00' },
    ],
  }
  const view = await render(createElement(CreatedItemLine, { item: edited }))

  assert.match(
    view.text(),
    /Task updated: Rent · Priority: No priority → High · Date: — → .*28.*, 09:00/u,
  )
  answers.undoAction = ok({ state: 'undone' })
  await view.press('Undo')
  assert.deepEqual(sent.at(-1), { kind: 'undoAction', id })
  assert.match(view.text(), /Undone/u)
  await view.unmount()
})

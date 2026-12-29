import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { ProofItem, RunProof } from './proof'
import type { UndoTurn } from '../../../shared/mexerica/turn-undo-screen'
import type { Message, Tab } from '../../components/agent/panel/model'
import type { Root } from 'react-dom/client'

const dom = new Window({ url: 'http://localhost' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

let changed: UndoTurn[] = []

mock.module('../chat/checkpoints/useReplyTurns', () => ({ useReplyTurns: () => changed }))

const { ProofLine } = await import('./ProofLine')
const { setActivityDetailLevel } = await import('../activity-detail/preference')

const base: RunProof = {
  read: { files: 0, pages: 0, searches: 0 },
  done: { files: 0, messages: 0, commands: 0, other: 0 },
  asked: 0,
  failed: 0,
  unconfirmed: 0,
  refused: 0,
  items: [],
}
const file = (state: ProofItem['state'], name: string): ProofItem => ({ state, kind: 'file', name })
const tab = { sessionId: 's', title: 'x', messages: [] } as unknown as Tab

let root: Root | null = null

async function render(data?: Partial<RunProof>) {
  const host = dom.document.createElement('div')

  dom.document.body.appendChild(host)
  root = createRoot(host as unknown as HTMLElement)
  const parts = data ? [{ type: 'data-mexerica-proof', data: { ...base, ...data } }] : []

  await act(async () =>
    root?.render(
      <ProofLine tab={tab} message={{ id: 'a', role: 'assistant', parts } as unknown as Message} />,
    ),
  )

  return host
}

afterEach(async () => {
  await act(async () => {
    setActivityDetailLevel('everything')
    root?.unmount()
  })
  changed = []
  dom.document.body.innerHTML = ''
})

test('no receipt, no line', async () => {
  assert.equal((await render()).textContent, '')
})

test('closed at first: one line, what went wrong before what was done', async () => {
  const host = await render({
    failed: 1,
    done: { ...base.done, files: 1 },
    read: { ...base.read, pages: 4 },
    items: [file('done', 'precos.md')],
  })
  const button = host.querySelector('button')!

  assert.equal(button.getAttribute('aria-expanded'), 'false')
  assert.equal(
    button.textContent,
    'What the Agent did: Failures: 1 · Files saved: 1 · Pages read: 4',
  )
  assert.doesNotMatch(host.textContent, /precos\.md/u)
})

test('opened by its button: the names, how many more, and where it comes from', async () => {
  const host = await render({
    unconfirmed: 1,
    done: { ...base.done, files: 3, other: 1 },
    items: [
      { state: 'unconfirmed', kind: 'message' },
      file('done', 'a.md'),
      file('done', 'b.md'),
      { state: 'done', kind: 'action', tool: 'create_bot' },
    ],
  })
  const button = host.querySelector('button')!

  await act(async () => button.click())
  assert.equal(button.getAttribute('aria-expanded'), 'true')
  assert.match(host.textContent, /a\.md · b\.md · \+1 more/u)
  assert.match(host.textContent, /Not confirmed: 1Message/u)
  assert.match(host.textContent, /no result came back/u)
  assert.match(host.textContent, /Create an Agent/u)
  assert.match(host.textContent, /not from what the Agent wrote/u)
})

test('files the changes card already shows are not told twice', async () => {
  changed = [{ checkpointId: 'c1' } as UndoTurn]
  const saved = { done: { ...base.done, files: 2 }, items: [file('done', 'a.md')] }

  assert.equal((await render(saved)).textContent, '')
  assert.doesNotMatch((await render({ ...saved, failed: 1 })).textContent, /Files saved/u)
})

test('Zen shows the line only when something needs the person', async () => {
  await act(async () => setActivityDetailLevel('zen'))
  assert.equal((await render({ read: { ...base.read, pages: 2 } })).textContent, '')
  const host = await render({ refused: 1, read: { ...base.read, pages: 2 } })

  assert.match(host.textContent, /Not allowed: 1/u)
  assert.doesNotMatch(host.textContent, /Pages read/u)
})

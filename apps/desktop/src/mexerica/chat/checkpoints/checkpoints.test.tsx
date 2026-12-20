import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { UNDO_REASONS } from '../../../../shared/mexerica/turn-undo-screen'

import type {
  CheckpointsRequest,
  UndoItem,
  UndoTurn,
} from '../../../../shared/mexerica/turn-undo-screen'
import type { Message, Tab } from '../../../components/agent/panel/model'
import type { Root } from 'react-dom/client'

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

const asked: CheckpointsRequest[] = []
let turns: UndoTurn[] = []
const restorable: UndoItem[] = [
  { checkpointId: 'c1', rel: 'src/app.ts', change: 'modified', beforeSize: 1200, afterSize: 1500 },
]
const skipped: UndoItem[] = [
  { checkpointId: 'c1', rel: 'notes.md', change: 'modified', reason: 'changed_outside' },
]

Reflect.set(dom, 'api', {
  mexericaCheckpoints: async (request: CheckpointsRequest) => {
    asked.push(request)
    if (request.kind === 'list') return turns
    if (request.kind === 'preview') return { turns, restorable, skipped }
    if (request.kind === 'restore')
      return { ok: true, restored: restorable, skipped, stopped: false }
    if (request.kind === 'settings') return { keep: true, usedBytes: 2_500_000 }
    if (request.kind === 'erase') return { erased: true }

    return null
  },
})

const { ChangesCard, UndoGate } = await import('./index')
const { closeUndoPage } = await import('./undoPage')
const { blockText, reasonText } = await import('./skipCopy')
const { FileVersionsBlock } = await import('../../security/FileVersionsBlock')

const turn = (over: Partial<UndoTurn> = {}): UndoTurn => ({
  checkpointId: 'c1',
  turnKey: 'k1',
  startedAt: 100_500,
  endedAt: 105_000,
  created: 1,
  modified: 2,
  deleted: 0,
  more: 0,
  undone: false,
  ...over,
})

const messages = [
  { id: 'u1', role: 'user', createdAt: 100_000, parts: [] },
  { id: 'a1', role: 'assistant', createdAt: 101_000, parts: [] },
] as unknown as Message[]
let session = 0
const makeTab = (): Tab =>
  ({ sessionId: `s${++session}`, title: 'Plan', messages }) as unknown as Tab

let root: Root | null = null
let host: HTMLDivElement | null = null

async function render(node: React.ReactElement) {
  host = dom.document.createElement('div') as unknown as HTMLDivElement
  dom.document.body.appendChild(host as unknown as Node)
  root = createRoot(host)
  await act(async () => root?.render(node))
  await act(async () => await new Promise((resolve) => setTimeout(resolve, 0)))

  return host
}

const button = (label: string) =>
  [...(host?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label)

afterEach(async () => {
  await act(async () => closeUndoPage())
  asked.length = 0
  await act(async () => root?.unmount())
  host?.remove()
  root = null
})

test('the card under the reply says how many files changed, with Undo', async () => {
  turns = [turn()]
  const tab = makeTab()
  const el = await render(<ChangesCard tab={tab} message={messages[1]!} />)

  assert.match(el.textContent ?? '', /Changes · 3 files/)
  assert.match(el.textContent ?? '', /1 created, 2 changed/)
  assert.ok(button('Undo'))
  assert.equal(button('See changes'), undefined)
})

test('no card under the person’s message, and "Undone" once the round is back', async () => {
  turns = [turn({ undone: true })]
  const tab = makeTab()
  const el = await render(
    <>
      <ChangesCard tab={tab} message={messages[0]!} />
      <ChangesCard tab={tab} message={messages[1]!} onViewChanges={() => {}} />
    </>,
  )

  assert.equal(el.querySelectorAll('section').length, 1)
  assert.match(el.textContent ?? '', /Undone/)
  assert.equal(button('Undo'), undefined)
  assert.ok(button('See changes'))
})

test('Undo opens the page in place of the conversation, then puts the picked files back', async () => {
  turns = [turn()]
  const tab = makeTab()
  const el = await render(
    <>
      <ChangesCard tab={tab} message={messages[1]!} />
      <UndoGate tab={tab} list={<p>transcript</p>} />
    </>,
  )

  assert.match(el.textContent ?? '', /Changes in this conversation · 3 files/)
  await act(async () => button('Undo')?.click())
  await act(async () => await new Promise((resolve) => setTimeout(resolve, 0)))
  const text = el.textContent ?? ''

  assert.doesNotMatch(text, /transcript/)
  assert.match(text, /The conversation stays the same\./)
  assert.match(text, /even what you saved in that time\./)
  assert.match(text, /Bots that run in the cloud are not included here\./)
  assert.match(text, /src\/app\.ts/)
  assert.match(text, /Changed after the round\./)
  assert.deepEqual(
    asked.find((r) => r.kind === 'preview'),
    {
      kind: 'preview',
      sessionId: tab.sessionId,
      checkpointIds: ['c1'],
    },
  )

  await act(async () => button('Undo 1 file')?.click())
  await act(async () => await new Promise((resolve) => setTimeout(resolve, 0)))

  assert.deepEqual(
    asked.find((r) => r.kind === 'restore'),
    {
      kind: 'restore',
      sessionId: tab.sessionId,
      checkpointIds: ['c1'],
      rels: ['src/app.ts'],
    },
  )
  assert.match(el.textContent ?? '', /1 file is back\./)
})

test('every reason and lock is a sentence, never a code', () => {
  for (const reason of UNDO_REASONS) {
    const text = reasonText({ reason, laterAt: 1_000 })

    assert.ok(text.length > 10, reason)
    assert.doesNotMatch(text, /_|runtime|checkpoint|vault/i, reason)
  }
  for (const block of ['active', 'unknown', 'undoing', 'off'] as const)
    assert.doesNotMatch(blockText(block), /_|runtime/i)
})

test('Settings › Security erases kept versions only after asking on the row itself', async () => {
  const el = await render(<FileVersionsBlock />)

  assert.match(el.textContent ?? '', /2\.5 MB in use/)
  assert.ok(el.querySelector('[role="switch"][aria-checked="true"]'))
  await act(async () => button('Erase versions')?.click())
  assert.match(el.textContent ?? '', /Erase every kept version\?/)
  assert.equal(asked.filter((r) => r.kind === 'erase').length, 0)
  await act(async () => button('Erase versions')?.click())
  await act(async () => await new Promise((resolve) => setTimeout(resolve, 0)))
  assert.equal(asked.filter((r) => r.kind === 'erase').length, 1)
})

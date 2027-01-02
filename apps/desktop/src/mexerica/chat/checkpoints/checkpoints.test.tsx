import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { readFileSync } from 'node:fs'
import path from 'node:path'

import { UNDO_REASONS } from '../../../../shared/mexerica/turn-undo-screen'

import type {
  CheckpointsRequest,
  UndoItem,
  UndoTurn,
} from '../../../../shared/mexerica/turn-undo-screen'
import type { AgentPersistedMessage } from '../../../api'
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
let restoreReply: unknown = null
let restorable: UndoItem[] = []
const someRestorable: UndoItem[] = [
  { checkpointId: 'c1', rel: 'src/app.ts', change: 'modified', beforeSize: 1200, afterSize: 1500 },
]
const skipped: UndoItem[] = [
  { checkpointId: 'c1', rel: 'notes.md', change: 'modified', reason: 'changed_outside' },
]

Reflect.set(dom, 'api', {
  localRuntimeGetState: async () => ({ userId: 'owner', deviceId: 'here', agents: {} }),
  onLocalRuntimeState: () => () => {},
  mexericaCheckpoints: async (request: CheckpointsRequest) => {
    asked.push(request)
    if (request.kind === 'copy') return { ok: true, archive: 'Mexerica-example.zip' }
    if (request.kind === 'list') return turns
    if (request.kind === 'preview')
      return {
        turns,
        restorable,
        skipped,
        canCopy: Boolean(request.remote),
        ticket: request.remote ? 'ticket-' + asked.length : undefined,
      }
    if (request.kind === 'restore')
      return restoreReply ?? { ok: true, restored: restorable, skipped, stopped: false }
    if (request.kind === 'settings') return { keep: true, usedBytes: 2_500_000 }
    if (request.kind === 'erase') return { erased: true }

    return null
  },
})

const switchModule = '../../../../shared/mexerica/turn-undo'
const turnUndo = { ...(await import(switchModule)) }
/** The app's switch: on for the feature's tests, off for the one that checks nothing shows. */
const switchUndo = (on: boolean) =>
  mock.module(switchModule, () => ({ ...turnUndo, TURN_UNDO_ENABLED: on }))

switchUndo(true)

const { ChangesCard, UndoGate } = await import('./index')
const { closeUndoPage, openUndoPage } = await import('./undoPage')
const skipCopy = await import('./skipCopy')
const { blockText, reasonText } = skipCopy
const { FileVersionsBlock } = await import('../../security/FileVersionsBlock')
const { fromPersistedMessages } = await import('../../../components/agent/panel/persistence')

// The stored reply the server sends (shared/mexerica/turn-undo-reply.fixture.json).
const fixture = JSON.parse(
  readFileSync(
    path.join(import.meta.dir, '../../../../shared/mexerica/turn-undo-reply.fixture.json'),
    'utf8',
  ),
) as { reply: AgentPersistedMessage }
const keyOf = (turnKey: string) => ({ type: 'data-mexerica-turn', data: { turnKey } })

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
  { id: 'a1', role: 'assistant', createdAt: 101_000, parts: [keyOf('k1')] },
  { id: 'u2', role: 'user', createdAt: 102_000, parts: [] },
  { id: 'a2', role: 'assistant', createdAt: 103_000, parts: [keyOf('k2')] },
] as unknown as Message[]
let session = 0
const makeTab = (list = messages): Tab =>
  ({ sessionId: `s${++session}`, title: 'Plan', messages: list }) as unknown as Tab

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

const buttons = (label: string) =>
  [...dom.document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === label)
const button = (label: string) => buttons(label)[0] as unknown as HTMLButtonElement | undefined
const tick = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 0)))

afterEach(async () => {
  await act(async () => closeUndoPage())
  asked.length = 0
  restoreReply = null
  restorable = someRestorable
  await act(async () => root?.unmount())
  host?.remove()
  root = null
})

restorable = someRestorable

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

  assert.doesNotMatch(el.textContent ?? '', /Changes in this conversation/)
  await act(async () => button('Undo')?.click())
  await act(async () => await new Promise((resolve) => setTimeout(resolve, 0)))
  const text = el.textContent ?? ''

  assert.doesNotMatch(text, /transcript/)
  assert.match(text, /The conversation stays the same\./)
  assert.match(text, /even what you saved in that time\./)
  assert.match(text, /Agents that run in the cloud are not included here\./)
  assert.match(text, /src\/app\.ts/)
  assert.match(text, /before this Agent reply\./)
  assert.match(text, /Stay as they are/)
  assert.match(text, /Changed later, outside this reply\./)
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
  await act(async () => button('Back to the conversation')?.click())
  assert.match(el.textContent ?? '', /transcript/)
})

test('the round of a follow-up stays on its own reply, and the link shows for two replies', async () => {
  turns = [turn(), turn({ checkpointId: 'c2', turnKey: 'k2', startedAt: 102_005 })]
  const tab = makeTab()
  const el = await render(
    <>
      <ChangesCard tab={tab} message={messages[1]!} />
      <ChangesCard tab={tab} message={messages[3]!} />
      <UndoGate tab={tab} list={<p>transcript</p>} />
    </>,
  )

  assert.equal(el.querySelectorAll('section').length, 2)
  assert.match(el.textContent ?? '', /Changes in this conversation· 6 files/)
  await act(async () => buttons('Undo')[1]?.click())
  await tick()
  assert.deepEqual(asked.find((r) => r.kind === 'preview')?.checkpointIds, ['c2'])
})

test('a moved conversation offers both histories and retries with a fresh remote review', async () => {
  turns = [turn(), turn({ checkpointId: 'c2', turnKey: 'k2' })]
  const tab = { ...makeTab(), runtimeId: 'local_owner_other' }
  const el = await render(<UndoGate tab={tab} teamId="team" list={<p>transcript</p>} />)

  assert.match(el.textContent ?? '', /Changes in this conversation/)
  await act(async () => button('Latest changes on the other computer')?.click())
  await tick()
  assert.deepEqual(asked.find((r) => r.kind === 'preview')?.remote, {
    teamId: 'team',
    runtimeId: tab.runtimeId,
  })
  restoreReply = { ok: false, block: 'active' }
  await act(async () => button('Undo 1 file')?.click())
  const first = asked.find((r) => r.kind === 'restore')

  assert.ok(first?.ticket)
  restoreReply = null
  restorable = [...someRestorable, { checkpointId: 'c1', rel: 'later.txt', change: 'created' }]
  await act(async () => button('Try again')?.click())
  await tick()
  assert.equal(asked.filter((r) => r.kind === 'preview').length, 2)
  assert.equal(asked.filter((r) => r.kind === 'restore').length, 1)
  assert.match(el.textContent ?? '', /later.txt/)
  await act(async () => button('Undo 1 file')?.click())
  const second = asked.filter((r) => r.kind === 'restore')[1]

  assert.ok(second?.ticket)
  assert.notEqual(second.ticket, first.ticket)
  assert.deepEqual(second.rels, ['src/app.ts'])
})

test('a round saved just after its reply ends still gets its card', async () => {
  turns = []
  const tab = makeTab()
  const el = await render(<ChangesCard tab={tab} message={messages[1]!} />)

  assert.equal(el.querySelectorAll('section').length, 0)
  turns = [turn()]
  await act(async () => await new Promise((resolve) => setTimeout(resolve, 1_100)))
  assert.equal(el.querySelectorAll('section').length, 1)
})

test('a reply with no stored key, as an older server sends it, has no card, only the link', async () => {
  turns = [turn()]
  const tab = makeTab(messages.map((message) => ({ ...message, parts: [] })))
  const el = await render(
    <>
      <ChangesCard tab={tab} message={tab.messages[1]!} />
      <UndoGate tab={tab} list={<p>transcript</p>} />
    </>,
  )

  assert.equal(el.querySelectorAll('section').length, 0)
  assert.match(el.textContent ?? '', /Changes in this conversation/)
})

test('the stored reply the server sends keeps its key, and its card undoes that round', async () => {
  const [reply] = fromPersistedMessages([fixture.reply])
  const turnKey = (fixture.reply.parts[1] as { data: { turnKey: string } }).data.turnKey

  turns = [turn({ checkpointId: 'c9', turnKey }), turn()]
  const tab = makeTab([messages[0]!, reply!])

  await render(
    <>
      <ChangesCard tab={tab} message={reply!} />
      <UndoGate tab={tab} list={<p>transcript</p>} />
    </>,
  )

  assert.deepEqual(reply?.parts.at(-1), fixture.reply.parts[1])
  await act(async () => button('Undo')?.click())
  await tick()
  assert.deepEqual(asked.find((r) => r.kind === 'preview')?.checkpointIds, ['c9'])
})

test('a read-only tab gives no card', async () => {
  turns = [turn()]
  const tab = { ...makeTab(), readOnly: true } as Tab
  const el = await render(<ChangesCard tab={tab} message={messages[1]!} />)

  assert.equal(el.querySelectorAll('section').length, 0)
})

test('a failed undo keeps the list with the reason and Try again', async () => {
  turns = [turn()]
  restoreReply = { ok: false, block: 'undoing' }
  const tab = makeTab()
  const el = await render(<UndoGate tab={tab} list={<p>transcript</p>} />)

  await act(async () => openUndoPage(tab.sessionId, ['c1']))
  await tick()
  await act(async () => button('Undo 1 file')?.click())
  await tick()
  const text = el.textContent ?? ''

  assert.match(text, /Another undo is in progress\. Wait for it to finish\./)
  assert.match(text, /src\/app\.ts/)
  assert.equal(el.querySelector('[role="alert"] svg'), null)
  assert.ok(button('Try again'))
})

test('with nothing that can go back, only Back to the conversation', async () => {
  turns = [turn()]
  restorable = []
  const tab = makeTab()
  const el = await render(<UndoGate tab={tab} list={<p>transcript</p>} />)

  await act(async () => openUndoPage(tab.sessionId, ['c1']))
  await tick()

  assert.match(el.textContent ?? '', /Stay as they are/)
  assert.ok(button('Back to the conversation'))
  assert.equal(button('Cancel'), undefined)
  assert.equal(buttons('Undo 1 file').length + buttons('Undo 0 files').length, 0)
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

test('Settings › Security erases kept versions only after the destructive dialog', async () => {
  const el = await render(<FileVersionsBlock />)

  assert.match(el.textContent ?? '', /2\.5 MB in use/)
  assert.match(el.textContent ?? '', /Keep file versions with each Agent reply/)
  assert.ok(el.querySelector('[role="switch"][aria-checked="true"]'))
  await act(async () => button('Erase versions')?.click())
  await tick()
  assert.match(dom.document.body.textContent ?? '', /Erase every kept version\?/)
  assert.equal(asked.filter((r) => r.kind === 'erase').length, 0)
  await act(async () => buttons('Erase versions').at(-1)?.click())
  await tick()
  assert.equal(asked.filter((r) => r.kind === 'erase').length, 1)
})

test('with the switch off, no card, link or file versions show, and nothing is asked', async () => {
  switchUndo(false)
  try {
    turns = [turn()]
    const tab = makeTab()
    const el = await render(
      <>
        <ChangesCard tab={tab} message={messages[1]!} />
        <UndoGate tab={tab} list={<p>transcript</p>} />
        <FileVersionsBlock />
      </>,
    )

    assert.equal(el.textContent, 'transcript')
    assert.deepEqual(asked, [])
  } finally {
    switchUndo(true)
  }
})

test('a later reply’s time shows the date when it is not today', () => {
  const { clock } = skipCopy
  const day = new Date(2026, 11, 20, 16, 41).getTime()

  assert.doesNotMatch(clock(day, day), /Dec/)
  assert.match(clock(day, day + 2 * 86_400_000), /Dec/)
})

test('copying a previous version uses a separate action and never undoes the work', async () => {
  const tab = { ...makeTab(), runtimeId: 'local_owner_other' }
  const el = await render(<UndoGate tab={tab} teamId="team" list={<p>transcript</p>} />)

  await act(async () => button('Latest changes on the other computer')?.click())
  await tick()
  await act(async () =>
    button('Save previous versions in Downloads on the other computer')?.click(),
  )
  await tick()
  assert.deepEqual(asked.find((r) => r.kind === 'copy')?.rels, ['src/app.ts'])
  assert.equal(
    asked.some((r) => r.kind === 'restore'),
    false,
  )
  assert.match(el.textContent ?? '', /Mexerica-example.zip/)
})

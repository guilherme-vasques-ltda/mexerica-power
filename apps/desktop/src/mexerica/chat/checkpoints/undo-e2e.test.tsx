// End to end (MEP-1305, MEP-1488): rounds kept by the real tap, engine, worker and undo in a
// temporary folder, matched to the replies the server stores with their key, then undone from the
// card. Only the files change; the conversation stays the same.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { afterAll, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { CheckpointPool } from '../../../../electron/mexerica/checkpoints/pool.ts'
import { checkpointService } from '../../../../electron/mexerica/checkpoints/service.ts'
import { sandbox } from '../../../../electron/mexerica/checkpoints/test-helpers.ts'
import { folderIdentity } from '../../../../electron/project-workspaces/paths.ts'
import { TURN_META } from '../../../../shared/mexerica/turn-undo.ts'
import { realClock } from '../../../../test-fixtures/clock/jump-clock.bun.mjs'

import type { AccountContext } from '../../../../electron/auth-session.ts'
import type {
  SocketEvent,
  SocketLike,
} from '../../../../electron/main/local-runtime/tunnel-streams.ts'
import type { CheckpointsRequest, UndoTurn } from '../../../../shared/mexerica/turn-undo-screen'
import type { AgentPersistedMessage } from '../../../api'
import type { Tab } from '../../../components/agent/panel/model'
import type { Root } from 'react-dom/client'

realClock()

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

const box = sandbox()
const trash = path.join(box.dir, 'trash')
const userData = path.join(box.dir, 'user-data')

mkdirSync(trash)
mkdirSync(userData)
const { identity } = await folderIdentity(box.root)
const signal = new AbortController().signal
let ctx: AccountContext = {
  epoch: 1,
  api: 'https://api.test',
  token: 't',
  userId: 'user-1',
  signal,
}
const signIn = (userId: string) => {
  ctx = { ...ctx, epoch: ctx.epoch + 1, userId }
}
const pool = new CheckpointPool(
  pathToFileURL(path.join(import.meta.dir, '../../../../electron/mexerica/checkpoints/worker.ts')),
)
const service = checkpointService({
  userData,
  session: { context: () => ctx, subscribe: () => () => {}, settled: () => true },
  enabled: () => true,
  pool,
  picked: () => Promise.resolve([{ path: box.root, identity }]),
  home: box.dir,
  trash: (file) => {
    renameSync(file, path.join(trash, path.basename(file)))

    return Promise.resolve()
  },
})
const asked: CheckpointsRequest[] = []

Reflect.set(dom, 'api', {
  mexericaCheckpoints: (request: CheckpointsRequest) => {
    asked.push(request)

    return service.request(request)
  },
})

const { ChangesCard, UndoGate } = await import('./index')
const { turnsOfReply } = await import('./turnMatch')
const { fromPersistedMessages } = await import('../../../components/agent/panel/persistence')
const { toUiMessages } = await import('../../../components/agent/panel/toUiMessages')

afterAll(async () => {
  await pool.close()
  box.done()
})

type Listener = (event: SocketEvent) => void

/** A socket that answers the runtime's state with no session running. */
function idleControl(): SocketLike {
  const listeners: Record<string, Listener[]> = {}
  const emit = (type: string, event: SocketEvent = {}) =>
    setTimeout(() => listeners[type]?.forEach((listener) => listener(event)), 0)

  emit('open')

  return {
    send: (data) => {
      const { id } = JSON.parse(String(data)) as { id: number }

      emit('message', { data: JSON.stringify({ jsonrpc: '2.0', id, result: { sessions: [] } }) })
    },
    close: () => {},
    addEventListener: (type, listener) => {
      listeners[type] = [...(listeners[type] ?? []), listener]
    },
  }
}

function transport() {
  const sent: string[] = []
  const listeners: Listener[] = []
  const socket: SocketLike & { readyState: number } = {
    readyState: 1,
    send: (data) => void sent.push(String(data)),
    close: () => {},
    addEventListener: (type, listener) => {
      if (type === 'message') listeners.push(listener)
    },
  }

  return {
    socket,
    sent,
    reply: (data: object) => listeners.forEach((l) => l({ data: JSON.stringify(data) })),
  }
}

const PATIENCE_MS = 10_000
const pause = () => new Promise((resolve) => setTimeout(resolve, 10))
const until = async (ok: () => boolean, wait: () => Promise<unknown> = pause) => {
  for (const end = Date.now() + PATIENCE_MS; !ok() && Date.now() < end;) await wait()
  assert.ok(ok(), `Still waiting. On the screen: ${dom.document.body.textContent ?? ''}`)
}

/** One round as the server asks it: its key in `_meta`, the Bot's work, then the reply. */
async function round(conversationId: string, turnKey: string, work: () => void) {
  const wire = transport()
  const tapped = service.wrap((purpose) => (purpose === 'transport' ? wire.socket : idleControl()))(
    'transport',
    'claude-code',
  )
  const meta = { v: 1, teamId: 'team-1', sessionId: conversationId, turnKey, owner: ctx.userId }

  tapped?.send(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'session/prompt',
      params: {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'go' }],
        _meta: {
          [TURN_META]: meta,
          'dev.openab/sessionMeta': { 'dev.openab/workingDir': box.root },
        },
      },
    }),
  )
  await until(() => wire.sent.length === 1)
  assert.equal(wire.sent[0]?.includes(turnKey), false)
  work()
  wire.reply({ jsonrpc: '2.0', id: 1, result: { stopReason: 'end_turn' } })
  await Promise.all(service.tracker.settling)
}

const said = (id: string, role: 'user' | 'assistant', text: string, turnKey?: string) =>
  ({
    id,
    role,
    parts: [
      { type: 'text', text },
      ...(turnKey ? [{ type: 'data-mexerica-turn', data: { turnKey } }] : []),
    ],
  }) satisfies AgentPersistedMessage

const read = (rel: string) => readFileSync(path.join(box.root, rel), 'utf8')
const key = { edit: randomUUID(), swap: randomUUID(), other: randomUUID(), account: randomUUID() }

box.write('a.txt', 'v1')
box.write('b.txt', 'kept')
box.write('c.txt', 'other')
await round('conversation-1', key.edit, () => box.write('a.txt', 'v2'))
await round('conversation-1', key.swap, () => {
  rmSync(path.join(box.root, 'b.txt'))
  box.write('made.txt', 'by the Bot')
})
await round('conversation-2', key.other, () => box.write('c.txt', 'other, changed'))
signIn('user-2')
await round('conversation-1', key.account, () => box.write('c.txt', 'other, changed again'))
signIn('user-1')

// What the server stores and sends back for conversation-1 (apps/backend reply-key.ts).
const stored: AgentPersistedMessage[] = [
  said('u1', 'user', 'Change a.txt'),
  said('a1', 'assistant', 'Changed.', key.edit),
  said('u2', 'user', 'Delete b.txt and make a new file'),
  said('a2', 'assistant', 'Done.', key.swap),
  said('u3', 'user', 'Just answer'),
  said('a3', 'assistant', 'Sure.'),
  said('u4', 'user', 'Again'),
  said('a4', 'assistant', 'Copied key of another conversation.', key.other),
  said('u5', 'user', 'And again'),
  said('a5', 'assistant', 'Key of another account.', key.account),
]
const sent = structuredClone(stored)
const messages = fromPersistedMessages(stored)
const tab = { sessionId: 'conversation-1', title: 'Files', messages } as unknown as Tab
const before = {
  stored: structuredClone(stored),
  shown: structuredClone(messages),
  resent: toUiMessages(messages),
}
const turns = (await service.request({ kind: 'list', sessionId: 'conversation-1' })) as UndoTurn[]

let roots: Root[] = []

async function render(node: React.ReactElement) {
  const host = dom.document.createElement('div') as unknown as HTMLDivElement
  const root = createRoot(host)

  dom.document.body.appendChild(host as unknown as Node)
  roots.push(root)
  await act(async () => root.render(node))

  return host
}

/** Waits for the screen, however long the files take on a busy machine. */
const shows = (ok: () => boolean) =>
  until(ok, () =>
    act(async () => {
      await pause()
    }),
  )

async function unmountAll() {
  for (const root of roots) await act(async () => root.unmount())
  roots = []
  dom.document.body.innerHTML = ''
}

const button = (label: string) =>
  [...dom.document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as
    HTMLButtonElement | undefined

async function press(label: string) {
  await shows(() => button(label)?.disabled === false)
  await act(async () => button(label)?.click())
}

test('each reply takes only the round whose server key it carries', async () => {
  assert.deepEqual(turns.map((turn) => turn.turnKey).sort(), [key.edit, key.swap].sort())
  const keysOf = async (sessionId: string) =>
    ((await service.request({ kind: 'list', sessionId })) as UndoTurn[]).map((turn) => turn.turnKey)

  assert.deepEqual(await keysOf('conversation-2'), [key.other])
  signIn('user-2')
  assert.deepEqual(await keysOf('conversation-1'), [key.account])
  signIn('user-1')
  const roundOf = (id: string) => turnsOfReply(messages, id, turns).map((turn) => turn.turnKey)

  assert.deepEqual(roundOf('a1'), [key.edit])
  assert.deepEqual(roundOf('a2'), [key.swap])
  for (const id of ['u1', 'a3', 'a4', 'a5']) assert.deepEqual(roundOf(id), [], id)

  const hosts: Record<string, HTMLDivElement> = {}

  for (const message of messages)
    hosts[message.id] = await render(<ChangesCard tab={tab} message={message} />)
  await shows(() => dom.document.querySelectorAll('section').length > 0)
  const cards = Object.fromEntries(
    Object.entries(hosts).map(([id, host]) => [id, host.querySelectorAll('section').length]),
  )

  await unmountAll()
  assert.deepEqual(cards, { u1: 0, a1: 1, u2: 0, a2: 1, u3: 0, a3: 0, u4: 0, a4: 0, u5: 0, a5: 0 })
}, 30_000)

test('Undo on a reply puts edited and deleted files back and sends created ones to the Trash', async () => {
  const undoFrom = async (reply: string, label: string) => {
    const host = await render(
      <>
        <ChangesCard tab={tab} message={messages.find((m) => m.id === reply)!} />
        <UndoGate tab={tab} list={<p>transcript</p>} />
      </>,
    )

    await press('Undo')
    await press(label)
    await shows(() => /back\./.test(host.textContent ?? ''))
    await press('Back to the conversation')
    assert.match(host.textContent ?? '', /transcript/)
    await unmountAll()
  }

  await undoFrom('a2', 'Undo 2 files')
  assert.equal(read('b.txt'), 'kept')
  assert.equal(existsSync(path.join(box.root, 'made.txt')), false)
  assert.equal(readFileSync(path.join(trash, 'made.txt'), 'utf8'), 'by the Bot')

  await undoFrom('a1', 'Undo 1 file')
  assert.equal(read('a.txt'), 'v1')
  assert.equal(read('c.txt'), 'other, changed again')
  assert.deepEqual(
    asked
      .filter((r) => r.kind === 'restore')
      .map((r) => (r as { checkpointIds: string[] }).checkpointIds),
    [
      [turns.find((t) => t.turnKey === key.swap)!.checkpointId],
      [turns.find((t) => t.turnKey === key.edit)!.checkpointId],
    ],
  )
  const after = (await service.request({ kind: 'list', sessionId: 'conversation-1' })) as UndoTurn[]

  assert.deepEqual(
    after.map((turn) => turn.undone),
    [true, true],
  )
}, 60_000)

test('the conversation stays the same after the undo: every message, the person’s and the Bot’s', () => {
  assert.deepEqual(stored, before.stored)
  assert.deepEqual(stored, sent)
  assert.deepEqual(tab.messages, before.shown)
  assert.equal(tab.messages.length, 10)
  assert.deepEqual(fromPersistedMessages(stored), before.shown)
  assert.deepEqual(toUiMessages(tab.messages), before.resent)
  assert.ok(before.resent.every((m) => !JSON.stringify(m).includes('data-mexerica-turn')))
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentMemoryItem } from '../../api'
import type { MemoryProvenancePart } from '../../components/agent/panel/parts'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
mock.module('posthog-js', () => ({ default: {} }))

const memory = (id: string, extra: Partial<AgentMemoryItem> = {}): AgentMemoryItem => ({
  id,
  type: 'fact',
  title: `Title ${id}`,
  text: `Text ${id}`,
  categories: [],
  convId: null,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
  userId: 'owner',
  appId: null,
  groupIds: [],
  ...extra,
})
const missing = () =>
  new Error('__ATLAS_API_ERROR__{"message":"Memory not found","code":"not_found"}')
let stored: Record<string, () => AgentMemoryItem>
let reads: unknown[]

Object.assign(dom, {
  api: {
    agentGetMemory: async (id: string, teamId?: string, scope?: string) => {
      reads.push([id, teamId, scope])

      return stored[id]()
    },
    agentGetMemoryAttribution: async () => ({ rows: [] }),
  },
})

const { createRoot } = await import('react-dom/client')
const { MemoryProvenancePartView } =
  await import('../../components/agent/panel/MemoryProvenancePartView')
const { MemoryIngestPartView } = await import('../../components/agent/panel/MemoryIngestPartView')
const { handleSseControlFrame } = await import('../../components/agent/panel/agentEventsSse')
const { fromPersistedMessages } = await import('../../components/agent/panel/persistence')
const { takeMemoryOpening } = await import('../memory-center/openMemory')
const { isNotFound } = await import('../../api/errors')

const opened: unknown[] = []

dom.addEventListener('mexerica:open-settings', (event) =>
  opened.push((event as unknown as CustomEvent).detail),
)

const frame = {
  type: 'memory-provenance',
  sessionId: 's',
  turnKey: 'turn',
  fetchedIds: ['a', 'b', 'c', 'd'],
  fetchedPersonalIds: ['a', 'b', 'd'],
  fetchedTeamIds: ['c'],
  labels: { a: 'Label a', b: 'Label b', c: 'Label c', d: 'Label d' },
}

/** The part a chat keeps after this frame arrives. */
function received(sse: Record<string, unknown>) {
  let tabs = [{ streamId: 'stream', sessionId: 's', messages: [] }] as never[]

  handleSseControlFrame(
    {
      setTabs: (update: (tabs: never[]) => never[]) => {
        tabs = update(tabs)
      },
      queueTranscriptSync: () => {},
    } as never,
    'stream',
    sse,
  )
  const [tab] = tabs as unknown as { messages: { parts: MemoryProvenancePart[] }[] }[]

  return tab.messages.flatMap((m) => m.parts).find((p) => p.type === 'memory-provenance')
}

const host = dom.document.body.appendChild(dom.document.createElement('div'))

async function show(part: MemoryProvenancePart) {
  const root = createRoot(host as unknown as HTMLElement)

  await act(async () =>
    root.render(<MemoryProvenancePartView part={part} teamId="t" section="lookedUp" />),
  )
  await act(async () => host.querySelector('button')?.click())

  return {
    row: (text: string) =>
      [...host.querySelectorAll('button')].find((item) => item.textContent.includes(text)),
    close: () => act(async () => root.unmount()),
  }
}

beforeEach(() => {
  reads = []
  opened.length = 0
  stored = {
    a: () => memory('a'),
    b: () =>
      memory('b', {
        recallMode: 'profile',
        governance: {
          revision: 1,
          feedback: 'useful',
          confidence: 'confirmed',
          origin: 'saved',
          validUntil: null,
          expired: false,
        },
      }),
    c: () => memory('c'),
    d: () => memory('d'),
  }
})

test('a new frame keeps known reasons, through a transcript reload too', () => {
  const part = received({ ...frame, matchedBy: { a: 'text', b: 'meaning', c: 'both', d: 'magic' } })
  const matchedBy = { a: 'text', b: 'meaning', c: 'both' }

  assert.deepEqual(part?.matchedBy, matchedBy)
  const [message] = fromPersistedMessages([
    { id: 'm', role: 'assistant', parts: [part] },
  ] as never) as unknown as { parts: MemoryProvenancePart[] }[]

  assert.deepEqual(message.parts[0].matchedBy, matchedBy)
})

test('an old frame, or a malformed field, still lists its memories without a reason', async () => {
  for (const extra of [{}, { matchedBy: null }, { matchedBy: ['text'] }, { matchedBy: 'both' }]) {
    const part = received({ ...frame, ...extra })

    assert.ok(part)
    assert.equal('matchedBy' in part, false)
    const view = await show(part)

    assert.ok(view.row('Title a'))
    assert.doesNotMatch(host.textContent, /same words|same meaning|words and meaning/)
    await view.close()
  }
})

test('each memory says why it appeared, never with a number', async () => {
  const part = received({ ...frame, matchedBy: { a: 'text', b: 'meaning', c: 'both' } })

  assert.ok(part)
  const view = await show(part)

  assert.match(view.row('Title a')?.textContent ?? '', /same words/)
  assert.match(view.row('Title b')?.textContent ?? '', /same meaning/)
  assert.match(view.row('Title b')?.textContent ?? '', /pinned to your profile/)
  assert.match(view.row('Title b')?.textContent ?? '', /you marked it as useful/)
  assert.match(view.row('Title c')?.textContent ?? '', /words and meaning/)
  assert.doesNotMatch(view.row('Title a')?.textContent ?? '', /pinned|useful/)
  assert.doesNotMatch(view.row('Title d')?.textContent ?? '', /words|meaning/)
  assert.doesNotMatch(host.textContent, /%|score|0\.\d/)
  await view.close()
})

test('a click asks for the memory in its own scope and passes nothing but its id', async () => {
  const part = received(frame)

  assert.ok(part)
  const view = await show(part)

  await act(async () => view.row('Title c')?.click())
  assert.deepEqual(opened, ['workspace.memories#team'])
  assert.equal(takeMemoryOpening('team'), 'c')
  assert.equal(takeMemoryOpening('team'), undefined)
  await act(async () => view.row('Title a')?.click())
  assert.equal(opened[1], 'workspace.memories')
  assert.equal(takeMemoryOpening('team'), undefined)
  assert.deepEqual(reads.slice(0, 4), [
    ['a', 't', 'personal'],
    ['b', 't', 'personal'],
    ['d', 't', 'personal'],
    ['c', 't', 'team'],
  ])
  await view.close()
})

test('a removed or foreign memory cannot be clicked; a passing failure still can', async () => {
  assert.ok(isNotFound(missing()))
  stored.a = () => {
    throw missing()
  }
  stored.d = () => {
    throw new Error('fetch failed')
  }
  const part = received(frame)

  assert.ok(part)
  const view = await show(part)

  assert.equal(view.row('Label a'), undefined)
  assert.match(host.textContent, /Label a.*Memory unavailable/)
  assert.ok(view.row('Label d'))
  assert.doesNotMatch(host.textContent, /not_found|ATLAS|fetch failed/)
  await view.close()
})

test('replayed transcript tail and reopened history show one read failure on the affected reply', async () => {
  const notice = { type: 'data-personal-memory-recall', data: { reason: 'unavailable' } }
  const reply = {
    id: 'failed-reply',
    role: 'assistant',
    parts: [notice, { type: 'text', text: 'First reply' }],
  }
  const next = {
    id: 'next-reply',
    role: 'assistant',
    parts: [{ type: 'text', text: 'Second reply' }],
  }
  let tabs = [
    { streamId: 'stream', sessionId: 's', messages: [] },
    { streamId: 'other-stream', sessionId: 'other-team-session', messages: [] },
  ]

  for (let replay = 0; replay < 2; replay += 1)
    handleSseControlFrame(
      {
        flushTextBuffer: () => {},
        setTabs: (update: (tabs: never[]) => never[]) => {
          tabs = update(tabs as never[])
        },
      } as never,
      'stream',
      { type: 'atlas-transcript-tail', messages: [reply], messagesFirstIndex: 0 },
    )

  assert.equal(tabs[0]?.messages.length, 1)
  assert.equal(tabs[1]?.messages.length, 0)
  const history = fromPersistedMessages([reply, next] as never)

  assert.deepEqual(tabs[0]?.messages, history.slice(0, 1))
  assert.equal(
    history[1]?.parts.some((part) => part.type === notice.type),
    false,
  )

  const part = history[0]?.parts[0]

  assert.ok(part?.type === 'data-personal-memory-recall')
  const root = createRoot(host as unknown as HTMLElement)

  await act(async () => root.render(<MemoryProvenancePartView part={part} teamId="t" />))
  assert.match(host.textContent, /look up your personal memories/)
  assert.equal(host.querySelector('button'), null)
  assert.deepEqual(reads, [])
  await act(async () => root.unmount())
})

test('a saved memory shows a readable type, and a failed read no technical text', async () => {
  const part = {
    type: 'memory-ingest',
    id: 'event',
    sessionId: 's',
    text: 'Memory updated',
    memories: [{ ...memory('a'), scopes: ['personal'] }],
  }
  const failing = { ...part, memories: undefined }

  Object.assign((dom as unknown as { api: object }).api, {
    agentGetMemoryIngestEvent: async () => {
      throw new Error('ECONNRESET 502')
    },
  })
  for (const shown of [part, failing]) {
    const root = createRoot(host as unknown as HTMLElement)

    await act(async () => root.render(<MemoryIngestPartView part={shown as never} />))
    await act(async () => host.querySelector('button')?.click())
    if (shown === part) {
      assert.match(host.textContent, /Fact/)
      assert.doesNotMatch(host.textContent, /fact/)
    } else {
      assert.match(host.textContent, /Couldn’t load the memory details\. Try again\./)
      assert.doesNotMatch(host.textContent, /ECONNRESET/)
    }
    await act(async () => root.unmount())
  }
})

import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { KEPT_MS, listedRows, mayKeep, messagesOf, rowsToKeep } from './record.ts'
import { keptChatsStore } from './store.ts'

import type { KeptChat } from './record.ts'
import type { ListedConversation, ReadConversation } from '../../../shared/mexerica/kept-chats.ts'

const NINA = { hub: 'https://a.example', userId: 'nina' }
const RUI = { hub: 'https://a.example', userId: 'rui' }
const flip = (bytes: Uint8Array) => Buffer.from(bytes.map((byte) => byte ^ 0x55))
const codec = {
  seal: (value: string) => flip(Buffer.from(value)),
  open: (bytes: Buffer) => flip(bytes).toString(),
}
const fine = () => {}
const row = (sessionId: string, more: object = {}) =>
  ({
    sessionId,
    title: sessionId,
    firstMessage: '',
    messageCount: 1,
    isOwner: true,
    ...more,
  }) as unknown as ListedConversation
const chat = (sessionId: string, at: number, openedAt = at): KeptChat => ({
  teamId: 't1',
  sessionId,
  at,
  openedAt,
  revision: null,
  messages: [{ id: 'm', role: 'user', text: 'jabuticaba' }],
})

async function withRoot(run: (root: string) => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), 'kept-chats-'))

  try {
    await run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('an account reads only its own, and the file shows no text', () =>
  withRoot(async (root) => {
    const store = keptChatsStore(root, codec)

    await store.change(NINA, fine, (record) => ({ ...record, chats: [chat('a', Date.now())] }))
    assert.equal((await store.read(NINA)).chats.length, 1)
    assert.equal((await store.read(RUI)).chats.length, 0)
    assert.equal((await store.read({ ...NINA, hub: 'https://b.example' })).chats.length, 0)
    const [file] = readdirSync(root)

    assert.ok(!readFileSync(join(root, file!)).includes('jabuticaba'))
  }))

test('an answer that lands after the account left writes nothing', () =>
  withRoot(async (root) => {
    const store = keptChatsStore(root, codec)
    let left = false
    const allowed = () => {
      if (left) throw new Error('left')
    }
    const writing = store.change(NINA, allowed, (record) => {
      left = true

      return { ...record, chats: [chat('a', Date.now())] }
    })

    await assert.rejects(writing)
    await store.eraseExcept([])
    assert.deepEqual(readdirSync(root), [])
  }))

test('signing out erases that account and leaves the other', () =>
  withRoot(async (root) => {
    const store = keptChatsStore(root, codec)

    for (const owner of [NINA, RUI])
      await store.change(owner, fine, (record) => ({ ...record, chats: [chat('a', Date.now())] }))
    await store.eraseExcept([RUI])
    assert.equal((await store.read(NINA)).chats.length, 0)
    assert.equal((await store.read(RUI)).chats.length, 1)
    await store.erase(RUI)
    assert.deepEqual(readdirSync(root), [])
  }))

test('it lasts 14 days, and a clock that went back ends it', () =>
  withRoot(async (root) => {
    let now = Date.now()
    const store = keptChatsStore(root, codec, () => now)
    const at = now

    await store.change(NINA, fine, () => ({
      lists: { t1: { 'mine:agent': { at, rows: [row('a')] } } },
      chats: [chat('a', at)],
    }))
    now = at + KEPT_MS - 1
    assert.equal((await store.read(NINA)).chats.length, 1)
    for (const day of [at + KEPT_MS, at - 1]) {
      now = day
      const record = await store.read(NINA)

      assert.deepEqual(record, { lists: {}, chats: [] })
      assert.deepEqual(
        listedRows({ lists: { t1: { x: { at, rows: [row('a')] } } }, chats: [] }, 't1', now),
        [],
      )
    }
  }))

test('a file nobody confirmed in 14 days leaves the disk, its account still signed in', () =>
  withRoot(async (root) => {
    const store = keptChatsStore(root, codec)

    for (const owner of [NINA, RUI])
      await store.change(owner, fine, (record) => ({ ...record, chats: [chat('a', Date.now())] }))
    const [old, recent] = readdirSync(root)
    const long = (Date.now() - KEPT_MS) / 1000

    utimesSync(join(root, old!), long, long)
    await store.eraseExcept([NINA, RUI])
    assert.deepEqual(readdirSync(root), [recent])
  }))

test('a row carries the words of a chat only when that chat is kept, or has no title', () =>
  withRoot(async (root) => {
    const at = Date.now()
    const store = keptChatsStore(root, codec)
    const words = { firstMessage: 'primeira', lastMessage: { text: 'ultima' } }
    const rows = [row('a', words), row('b', words), row('c', { ...words, title: '' })]

    await store.change(NINA, fine, () => ({
      lists: { t1: { 'mine:agent': { at, rows } } },
      chats: [chat('a', at)],
    }))
    const kept = listedRows(await store.read(NINA), 't1', at)

    assert.deepEqual(
      kept.map(({ firstMessage, lastMessage }) => [firstMessage, lastMessage?.text]),
      [
        ['', 'ultima'],
        ['', undefined],
        ['primeira', undefined],
      ],
    )
  }))

test('only the ten chats opened last stay', () =>
  withRoot(async (root) => {
    const now = Date.now()
    const store = keptChatsStore(root, codec)

    await store.change(NINA, fine, (record) => ({
      ...record,
      chats: Array.from({ length: 12 }, (_, i) => chat(`c${String(i)}`, now, now + i)),
    }))
    const ids = (await store.read(NINA)).chats.map(({ sessionId }) => sessionId)

    assert.equal(ids.length, 10)
    assert.ok(!ids.includes('c0') && !ids.includes('c1'))
  }))

test('a damaged file is deleted, with no copy left', () =>
  withRoot(async (root) => {
    const store = keptChatsStore(root, codec)

    await store.change(NINA, fine, (record) => ({ ...record, chats: [chat('a', Date.now())] }))
    writeFileSync(join(root, readdirSync(root)[0]!), 'oops')
    assert.deepEqual(await store.read(NINA), { lists: {}, chats: [] })
    assert.deepEqual(readdirSync(root), [])
  }))

test('a message keeps only who, when and what was written', () => {
  const secret = 'SEGREDO'
  const detail = {
    messages: [
      {
        id: 'm1',
        role: 'assistant',
        createdAt: '2026-12-30T10:00:00.000Z',
        metadata: { sender: { type: 'agent', id: 'b', displayName: 'Pomar' } },
        parts: [
          { type: 'text', text: 'Pronto.' },
          { type: 'tool-shell', input: secret, output: secret, errorText: secret },
          { type: 'reasoning', text: secret },
          { type: 'data-model-context', data: { text: secret } },
          { type: 'memory-ingest', text: secret },
          { type: 'file', url: `data:image/png;base64,${secret}` },
          { type: 'local-file', path: `/home/nina/${secret}` },
        ],
      },
      { id: 'm2', role: 'user', parts: [{ type: 'text', text: 'Oi' }] },
    ],
  } as unknown as ReadConversation
  const kept = messagesOf(detail, 'nina')

  assert.ok(!JSON.stringify(kept).includes(secret))
  assert.deepEqual(kept, [
    {
      id: 'm1',
      role: 'assistant',
      author: 'Pomar',
      at: '2026-12-30T10:00:00.000Z',
      text: 'Pronto.',
      more: true,
    },
    { id: 'm2', role: 'user', text: 'Oi' },
  ])
})

test('in a chat with an Agent only the reader’s own messages are theirs', () => {
  const from = (type: string, id: string) => ({
    id,
    role: 'user',
    metadata: { sender: { type, id, displayName: id } },
    parts: [{ type: 'text', text: 'Oi' }],
  })
  const messages = [from('user', 'nina'), from('agent', 'pomar'), from('user', 'caio')]
  const roles = (kind: string) =>
    messagesOf({ kind, messages } as unknown as ReadConversation, 'nina').map(({ role }) => role)

  assert.deepEqual(roles('channel'), ['user', 'assistant', 'assistant'])
  assert.deepEqual(roles('agent'), ['user', 'assistant', 'user'])
})

test('nothing reserved is kept, nor what belongs to it', () => {
  const rows = [
    row('open'),
    row('shut', { reservedFromBots: true }),
    row('topic', { botTopicOf: 'shut' }),
    row('task', { parentSessionId: 'topic' }),
    row('room', { agentSessionIds: ['open', 'shut'] }),
    row('left', { reservedMemberId: 'shut' }),
    row('orphan', { credentialSource: { sessionId: 'unknown' } }),
    row('child', { parentSessionId: 'open', instructions: 'SEGREDO' }),
  ]
  const kept = rowsToKeep(rows, [])

  assert.deepEqual(
    kept.map(({ sessionId }) => sessionId),
    ['open', 'child'],
  )
  assert.ok(!JSON.stringify(kept).includes('SEGREDO'))
  assert.equal(mayKeep(row('shut', { reservedFromBots: true }), kept), false)
  assert.equal(mayKeep(row('topic', { botTopicOf: 'shut' }), kept), false)
})

test('of the faces in a chat, only the one of its Agent is kept', () => {
  const bot = { id: 'pomar', name: 'Pomar', agent: { avatar: '02-leonardo' } }
  const caio = { id: 'caio', name: 'Caio', avatarURL: 'https://a.example/caio.png' }
  const rows = [
    row('direct', { faces: [{ ...bot, agent: { ...bot.agent, later: 'SEGREDO' } }] }),
    row('person', { faces: [caio] }),
    row('both', { faces: [bot, caio] }),
    row('room', { group: true, faces: [bot] }),
  ]

  assert.deepEqual(
    rowsToKeep(rows, []).map(({ faces }) => JSON.stringify(faces)),
    [JSON.stringify([bot]), undefined, undefined, undefined],
  )
})

test('another person’s chat is kept only when it is in the list', () => {
  const foreign = row('theirs', { isOwner: false })

  assert.equal(mayKeep(foreign, []), false)
  assert.equal(mayKeep(foreign, [foreign]), true)
  assert.equal(mayKeep(row('mine'), []), true)
})

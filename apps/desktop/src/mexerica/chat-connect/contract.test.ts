import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseCatalogCapabilities } from '../composio/contract.ts'

import {
  catalogConnectionKey,
  chatConnectMcpReady,
  isMcpConnectionOf,
  chatConnectBots,
  chatConnectReady,
  parseChatConnectAnswered,
  parseChatConnectCard,
} from './contract.ts'

test('only a server that answers the card itself (version 2) gets the card; older ones a plain question', () => {
  const caps = (body: Record<string, unknown>) =>
    parseCatalogCapabilities({ composioCatalog: true, composioConnections: true, ...body })

  assert.equal(chatConnectReady(caps({ chatConnect: 2 })), true)
  assert.equal(chatConnectReady(caps({ chatConnect: 3 })), true)
  assert.equal(chatConnectReady(caps({ chatConnect: 1 })), false)
  assert.equal(chatConnectReady(caps({})), false)
  assert.equal(chatConnectReady(caps({ chatConnect: '2' })), false)
  assert.equal(chatConnectReady(parseCatalogCapabilities({ chatConnect: 2 })), false)
  assert.equal(chatConnectReady(undefined), false)
})

test('the card is read as the server writes it; any other shape is a plain question', () => {
  const ask = (mexericaConnect: unknown, category = 'preference') => ({
    category,
    question: 'Connect Notion?',
    options: ['a', 'b'],
    mexericaConnect,
  })

  assert.deepEqual(parseChatConnectCard(ask({ service: 'notion' })), { service: 'notion' })
  assert.deepEqual(parseChatConnectCard(ask({})), {})
  assert.equal(parseChatConnectCard(ask({ service: 'notion' }, 'integration')), null)
  assert.equal(parseChatConnectCard(ask({ service: 'Notion!' })), null)
  assert.equal(parseChatConnectCard(ask({ service: 'notion', key: 'x' })), null)
  assert.equal(parseChatConnectCard(ask(['notion'])), null)
  assert.equal(parseChatConnectCard({ category: 'preference' }), null)
  assert.equal(parseChatConnectCard(null), null)
})

test('the answer names the connection as the server checks it', () => {
  assert.equal(
    catalogConnectionKey('64b5f1c2e4b0a1d2c3e4f5c1'),
    'composio:64b5f1c2e4b0a1d2c3e4f5c1',
  )
  const answered = {
    connection: 'composio:64b5f1c2e4b0a1d2c3e4f5c1',
    bots: ['b1'],
    forThisBot: true,
  }

  assert.deepEqual(parseChatConnectAnswered(answered), answered)
  assert.throws(() => parseChatConnectAnswered({ ...answered, connection: 'personal:x' }))
  assert.throws(() => parseChatConnectAnswered({ ...answered, bots: [1] }))
  assert.throws(() => parseChatConnectAnswered({ connection: answered.connection, bots: [] }))
})

test('the Bots offered are the person own; the Bot of this chat comes first and alone is chosen', () => {
  const rows = [
    { sessionId: 'other', title: 'Other', avatar: 'a' },
    { sessionId: 'task', title: 'Task', avatar: 'a', credentialSource: { sessionId: 'mine' } },
    { sessionId: 'mine', title: 'Mine', avatar: 'a' },
    { sessionId: 'shared', title: 'Shared', avatar: 'a', isOwner: false },
    { sessionId: 'chat', title: 'Chat' },
    { sessionId: 'room', title: 'Room', avatar: 'a', kind: 'channel' },
    { sessionId: 'run', title: 'Run', avatar: 'a', triggerRun: {} },
  ]
  const isBot = (row: { avatar?: string; kind?: string }) =>
    Boolean(row.avatar) && row.kind !== 'channel'

  assert.deepEqual(chatConnectBots(rows, 'task', isBot), {
    bots: [
      { id: 'mine', title: 'Mine' },
      { id: 'other', title: 'Other' },
    ],
    thisBot: 'mine',
  })
  assert.equal(chatConnectBots(rows, 'chat', isBot).thisBot, null)
})

test('an MCP server is offered from version 3 and named by its id or its query profile version', () => {
  const caps = (chatConnect: number) =>
    parseCatalogCapabilities({ composioCatalog: true, composioConnections: true, chatConnect })

  assert.equal(chatConnectMcpReady(caps(2)), false)
  assert.equal(chatConnectMcpReady(caps(3)), true)
  const id = '64b5f1c2e4b0a1d2c3e4f5d1'
  const versioned = `mcp:${id}:${'c'.repeat(64)}`

  assert.equal(isMcpConnectionOf(id, `mcp:${id}`), true)
  assert.equal(isMcpConnectionOf(id, versioned), true)
  assert.equal(isMcpConnectionOf(id, `mcp:${id}0`), false)
  assert.equal(isMcpConnectionOf(id, `composio:${id}`), false)
  const answered = { connection: versioned, bots: [], forThisBot: false }

  assert.deepEqual(parseChatConnectAnswered(answered), answered)
  assert.throws(() => parseChatConnectAnswered({ ...answered, connection: `${versioned}0` }))
})

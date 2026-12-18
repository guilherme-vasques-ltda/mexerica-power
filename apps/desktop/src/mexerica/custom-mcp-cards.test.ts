import assert from 'node:assert/strict'
import { test } from 'node:test'

import { customMcpCards, customMcpServerKey, withCustomMcpCards } from './custom-mcp-cards.ts'

const mcp = (account: string, principal: string) => ({ provider: 'mcp', account, principal })
const shape = (rows: ReturnType<typeof mcp>[]) =>
  customMcpCards(rows).map(({ name, rows: group }) => [name, group.length])

test('each custom connection to a different server gets its own card, named after it', () => {
  assert.deepEqual(
    shape([
      mcp('Agenda', 'https://agenda.example.com/mcp'),
      mcp('Wiki', 'https://wiki.example.org/mcp'),
      mcp('Estoque', 'https://estoque.example.net/sse'),
    ]),
    [
      ['Agenda', 1],
      ['Wiki', 1],
      ['Estoque', 1],
    ],
  )
})

test('accounts of the same server share one card, named after the server when their names differ', () => {
  const cards = customMcpCards([
    mcp('pessoal', 'https://tasks.example.com/mcp'),
    mcp('Wiki', 'https://wiki.example.org/mcp'),
    mcp('trabalho', 'https://TASKS.example.com/mcp/?token=abc#x'),
  ])

  assert.deepEqual(
    cards.map(({ name, host, rows }) => [name, host, rows.map(({ account }) => account)]),
    [
      ['tasks.example.com', 'tasks.example.com', ['pessoal', 'trabalho']],
      ['Wiki', 'wiki.example.org', ['Wiki']],
    ],
  )
})

test('same name on one server keeps that name; same name on two servers stays two cards', () => {
  assert.deepEqual(
    shape([
      mcp('Docs', 'https://docs.example.com/mcp'),
      mcp('Docs', 'https://docs.example.com/mcp'),
      mcp('Docs', 'https://other.example.com/mcp'),
    ]),
    [
      ['Docs', 2],
      ['Docs', 1],
    ],
  )
})

test('a different path on the same host is a different server', () => {
  assert.equal(
    customMcpCards([mcp('A', 'https://mcp.example.com/a'), mcp('B', 'https://mcp.example.com/b')])
      .length,
    2,
  )
})

test('only custom MCP rows become cards', () => {
  assert.deepEqual(
    customMcpCards([
      { provider: 'linear', account: 'Linear', principal: 'acme' },
      mcp('Wiki', 'https://wiki.example.org/mcp'),
    ]).map(({ name }) => name),
    ['Wiki'],
  )
  assert.deepEqual(customMcpCards([]), [])
})

test('the server key ignores query, fragment, trailing slash and case, and keeps an unparsable address', () => {
  assert.equal(
    customMcpServerKey(' HTTPS://Mcp.Example.com/Path/?key=1#top '),
    'https://mcp.example.com/path',
  )
  assert.equal(customMcpServerKey('not a url'), 'not a url')
})

const row = (id: string, account: string, principal: string, provider = 'mcp') => ({
  key: `${provider}:${id}`,
  provider,
  account,
  principal,
})

test('the grid keeps the custom item to add a server and adds one card per server', () => {
  const items = [
    { key: 'linear', name: 'Linear' },
    { key: 'mcp', name: 'Custom MCP server' },
  ]
  const rows = [
    row('a1', 'agenda', 'https://agenda.example.com/mcp'),
    row('t1', 'tarefas-pessoal', 'https://tasks.example.com/mcp'),
    row('t2', 'tarefas-trabalho', 'https://tasks.example.com/mcp'),
    row('l1', 'acme', 'acme', 'linear'),
  ]
  const cards = withCustomMcpCards(items, rows, { t2: 'data:image/png;base64,AAAA' })

  assert.deepEqual(
    cards.map(({ key, name, card }) => [key, name, card?.key, card?.rows.length, card?.icon]),
    [
      ['linear', 'Linear', undefined, undefined, undefined],
      ['mcp', 'Custom MCP server', 'mcp', 0, undefined],
      ['mcp', 'agenda', 'mcp:https://agenda.example.com/mcp', 1, undefined],
      ['mcp', 'tarefas', 'mcp:https://tasks.example.com/mcp', 2, 'data:image/png;base64,AAAA'],
    ],
  )
  assert.deepEqual(
    cards[3]!.card!.rows.map(({ key, account }) => [key, account]),
    [
      ['mcp:t1', 'tasks.example.com'],
      ['mcp:t2', 'tasks.example.com'],
    ],
    'each row keeps its key to open it, and its line names the server',
  )
})

test('without custom connections only the add card is left; without the item, nothing changes', () => {
  assert.deepEqual(
    withCustomMcpCards([{ key: 'mcp', name: 'Custom MCP server' }], []).map(({ card }) => card),
    [{ key: 'mcp', rows: [] }],
  )
  const items = [{ key: 'slack', name: 'Slack' }]

  assert.deepEqual(withCustomMcpCards(items, [row('a', 'agenda', 'https://a.example.com')]), items)
})

test('a server whose accounts share the start of their names is named after it', () => {
  const names = (...accounts: string[]) =>
    customMcpCards(accounts.map((account) => mcp(account, 'https://tasks.example.com/mcp'))).map(
      ({ name }) => name,
    )

  assert.deepEqual(names('tarefas-pessoal', 'tarefas-trabalho'), ['tarefas'])
  assert.deepEqual(names('agenda', 'agenda_2'), ['agenda'])
  assert.deepEqual(names('Docs1', 'Docs2'), ['tasks.example.com'], 'not cut inside a word')
  assert.deepEqual(names('ab-1', 'ab-2'), ['tasks.example.com'], 'too short to say which server')
})

import assert from 'node:assert/strict'
import test from 'node:test'

import { approvalTitle } from '../chat/approval-copy.ts'

import { saysWhatItAsks, whatItAsks } from './what-it-asks.ts'

const action = (title: string, input?: unknown) => whatItAsks({ title, input }).action

test("Mexerica's own tool says what it does, however the AI titles it", () => {
  for (const title of [
    'personal_notes_find',
    'mcp__nuphos-tools__personal_notes_find',
    'nuphos-tools: personal_notes_find',
    'nuphos-tools-personal_notes_find: personal_notes_find',
    'nuphos-tools_personal_notes_find',
  ])
    assert.equal(action(title), 'Search your notes', title)
})

test("a connector's tool comes with the connector's name, in every form an AI sends", () => {
  const named = 'Use the Correio connector: Enviar mensagem'

  assert.equal(action('mcp__correio__enviar_mensagem'), named)
  assert.equal(action('mcp.correio.enviar_mensagem'), named)
  assert.equal(action('correio-enviar_mensagem: enviar_mensagem'), named)
  assert.equal(action('MCP Tool enviar_mensagem', { ServerName: 'correio' }), named)
  assert.equal(
    action('mcp__mexerica-catalog__mcp_call', { tool: 'correio__enviar_mensagem' }),
    named,
  )
  assert.equal(
    action('mcp__composio__GMAIL_SEND_EMAIL'),
    'Use the Mexerica Plugins connector: Gmail send email',
  )
  assert.equal(action('correio_enviar_mensagem'), 'Use a connected app: Correio enviar mensagem')
})

test("a connector's tool never passes for one of Mexerica's", () => {
  assert.equal(action('mcp__other__save_memory'), 'Use the Other connector: Save memory')
  assert.equal(action('mcp__other__create_bot'), 'Use the Other connector: Create bot')
})

test('what the AI brings with it is said in plain words, with the file or the page', () => {
  assert.equal(action('Write notes.txt', { file_path: '/w/notes.txt' }), 'Write notes.txt')
  assert.equal(
    action('Fetch https://a.example', { url: 'https://a.example' }),
    'Open https://a.example',
  )
  assert.equal(action('WebFetch', { url: 'https://a.example' }), 'Open a web page')
  assert.equal(action('https://a.example', { url: 'https://a.example' }), 'Open https://a.example')
  assert.equal(
    action('/w/notes.txt', { filepath: '/w/notes.txt', diff: '+x' }),
    'Edit /w/notes.txt',
  )
  assert.equal(action('external_directory'), 'Use a folder outside this one')
  assert.equal(action(approvalTitle('external_directory')), 'Use a folder outside this one')
  // Its own sentence, which names nothing it was given, stays as it wrote it.
  assert.equal(action('Fetch the prices', { query: 'x' }), 'Fetch the prices')
})

test('a name that says nothing without its input still cannot be approved alone', () => {
  for (const title of ['Write', 'Read', 'Edit', 'Grep']) {
    assert.equal(saysWhatItAsks(whatItAsks({ title })), false, title)
    assert.equal(saysWhatItAsks(whatItAsks({ title, input: { path: '/w/a' } })), true, title)
  }
  for (const title of ['local_exec', 'Bash'])
    assert.equal(saysWhatItAsks(whatItAsks({ title, input: { description: 'x' } })), false, title)
})

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  approvalAction,
  approvalSentence,
  approveButtonText,
  computerActionText,
  detailsInput,
  isWithheldInput,
} from './approval-copy.ts'
import { mexericaToolLabel } from '../tool-labels.ts'
import { readCreatedItem } from './created-item.ts'
import { runtimeLabelText } from './runtime-labels.ts'

const NATIVE_CUA_TOOLS = [
  'chrome_open',
  'chrome_list_tabs',
  'chrome_read',
  'chrome_click',
  'chrome_type',
  'chrome_press_key',
  'chrome_scroll',
  'chrome_navigate',
  'chrome_show',
  'chrome_close',
  'chrome_stop',
  'mac_type_text',
  'mac_press_key',
]

test('the step title is quoted as written, whatever its language', () => {
  assert.equal(
    approvalAction('Conferir  Bots para criar lembrete pessoal'),
    'Conferir Bots para criar lembrete pessoal',
  )
  assert.equal(approvalAction('Steuerung des Bildschirms'), 'Steuerung des Bildschirms')
  assert.equal(approvalAction('MacBook da Ana の画面'), 'MacBook da Ana の画面')
  assert.equal(approvalAction('PR review'), 'PR review')
  assert.equal(approvalAction('   '), null)
  assert.equal(approvalAction(undefined), null)
  assert.equal(approvalAction('x'.repeat(200))?.length, 60)
  assert.equal(approveButtonText('criar lembrete'), 'Approve: criar lembrete')
  assert.equal(approveButtonText(null), 'Approve once')
  assert.match(approvalSentence('criar lembrete'), /criar lembrete/)
  assert.doesNotMatch(approvalSentence(null), /\{action\}/)
})

test('a label that only says a tool is in use is no action to approve', () => {
  for (const name of [
    'any_tool',
    'bash',
    'mcp__other__do_it',
    'mcp__composio__x',
    'select:read,grep',
  ])
    assert.equal(approvalAction(mexericaToolLabel(name)), null, name)
  assert.equal(
    approvalAction(mexericaToolLabel('mcp__nuphos-agent__create_bot')),
    'Create an Agent',
  )
})

test('a computer action never shows the name of its tool', () => {
  for (const tool of NATIVE_CUA_TOOLS)
    assert.doesNotMatch(computerActionText(tool), /_|chrome|mac/iu)
  assert.equal(computerActionText('mac_press_key'), 'Press a key')
  assert.equal(computerActionText('chrome_navigate'), 'Open a web page')
  assert.equal(computerActionText('not_known_yet'), 'Control the screen')
  assert.equal(isWithheldInput({ tool: 'mac_press_key', arguments: '[REDACTED]' }), true)
  assert.equal(isWithheldInput({ tool: 'delete_repo', arguments: '[REDACTED]' }), false)
})

test('a title that ends in a full stop does not double it', () => {
  assert.equal(approvalAction('Conferir a agenda de amanhã.'), 'Conferir a agenda de amanhã')
  assert.equal(approvalAction('画面を操作します。'), '画面を操作します')
  assert.equal(approvalAction('Waiting...'), 'Waiting...')
})

test('details never repeat the label and hide an input that only had one', () => {
  assert.equal(
    isWithheldInput({ tool: 'mac_press_key', arguments: '[REDACTED]', path: '/a' }),
    false,
  )
  assert.equal(detailsInput({ label: 'Conferir Bots' }), undefined)
  assert.deepEqual(detailsInput({ label: 'x', query: 'pão' }), { query: 'pão' })
  assert.deepEqual(detailsInput({ command: 'ls' }), { command: 'ls' })
  assert.equal(detailsInput('text'), 'text')
})

test('a created item is read from the tool result, in any of its shapes', () => {
  const created = {
    area: 'tasks',
    title: 'Comprar pão',
    due: { date: '2026-12-18', time: '08:00', zone: 'America/Sao_Paulo' },
    open: '/teams/t1/personal-tasks',
  }
  const expected = {
    area: 'tasks',
    title: 'Comprar pão',
    due: { date: '2026-12-18', time: '08:00' },
    open: '/teams/t1/personal-tasks',
  }
  const name = 'mcp__nuphos-tools__personal_task_create'

  assert.deepEqual(readCreatedItem(name, { structuredContent: { created } }), expected)
  assert.deepEqual(
    readCreatedItem(name, { content: [{ type: 'text', text: JSON.stringify({ created }) }] }),
    expected,
  )
  assert.deepEqual(readCreatedItem(name, JSON.stringify({ created })), expected)
  assert.equal(readCreatedItem('mcp__nuphos-tools__personal_tasks_list', { created }), null)
  assert.equal(readCreatedItem('create_thread', { created }), null)
  assert.equal(readCreatedItem(name, { created: { ...created, area: 'vault' } }), null)
  assert.deepEqual(readCreatedItem(name, { created: { ...created, open: 'https://evil.test' } }), {
    area: 'tasks',
    title: 'Comprar pão',
    due: { date: '2026-12-18', time: '08:00' },
  })
})

test('runtime sentences are translated; anything else passes as it is', () => {
  assert.equal(runtimeLabelText('Waiting for approval'), 'Waiting for approval')
  assert.equal(runtimeLabelText('The agent declined the request'), 'The Agent declined the request')
  assert.equal(runtimeLabelText('Plan step 2: buy bread'), 'Plan step 2: buy bread')
  assert.equal(runtimeLabelText('toString'), 'toString')
})
